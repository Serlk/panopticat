#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod desktop_actions;

use serde_json::Value;
use std::{
    process::Command,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder},
    tray::TrayIconBuilder,
    webview::NewWindowResponse,
    AppHandle, Manager, Theme, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_window_state::StateFlags;

const URL: &str = "http://127.0.0.1:8765/";
static WINDOW: AtomicUsize = AtomicUsize::new(1);
static FOCUSED: Mutex<Option<String>> = Mutex::new(None);

#[cfg(target_os = "linux")]
fn local_call(method: &str) -> Option<Value> {
    use std::{
        fs,
        io::{BufRead, BufReader, Read, Write},
        os::unix::{
            fs::{FileTypeExt, MetadataExt},
            net::UnixStream,
        },
    };
    let uid = fs::metadata("/proc/self").ok()?.uid();
    let path = format!("/run/user/{uid}/panopticat.sock");
    let info = fs::symlink_metadata(&path).ok()?;
    if info.uid() != uid || !info.file_type().is_socket() || info.mode() & 0o077 != 0 {
        return None;
    }
    let mut socket = UnixStream::connect(&path).ok()?;
    socket.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    socket
        .set_write_timeout(Some(Duration::from_secs(2)))
        .ok()?;
    let request = serde_json::json!({"cwd":"/","method":method,"args":{}});
    writeln!(socket, "{request}").ok()?;
    let mut line = String::new();
    BufReader::new(socket.take(1024))
        .read_line(&mut line)
        .ok()?;
    let reply: Value = serde_json::from_str(&line).ok()?;
    let value = &reply["result"];
    if reply["ok"] != true || value["version"] != 1 {
        return None;
    }
    Some(value.clone())
}

#[cfg(not(target_os = "linux"))]
fn local_call(_: &str) -> Option<Value> {
    None
}

fn health() -> Option<Value> {
    local_call("desktop_health")
}

fn session_cookie(value: &Value) -> Option<tauri::webview::cookie::Cookie<'static>> {
    use tauri::webview::cookie::{Cookie, SameSite};
    let token = value["cookie"].as_str()?;
    if token.len() != 43
        || !token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return None;
    }
    Some(
        Cookie::build(("pc_session", token.to_owned()))
            .domain("127.0.0.1")
            .path("/api")
            .http_only(true)
            .same_site(SameSite::Strict)
            .build(),
    )
}

// No remote Tauri IPC. Install a session cookie before the first HTTP navigation.
fn enter(w: tauri::WebviewWindow) {
    thread::spawn(move || {
        let Some(cookie) = local_call("desktop_session")
            .as_ref()
            .and_then(session_cookie)
        else {
            return;
        };
        let address = tauri::Url::parse("http://127.0.0.1:8765/api/session").unwrap();
        if w.set_cookie(cookie.clone()).is_err() {
            return;
        }
        for _ in 0..6 {
            if w.cookies_for_url(address.clone()).is_ok_and(|jar| {
                jar.iter().any(|c| {
                    c.name() == "pc_session"
                        && c.value() == cookie.value()
                        && c.http_only() == Some(true)
                })
            }) {
                let _ = w.navigate(URL.parse().unwrap());
                return;
            }
            thread::sleep(Duration::from_millis(80));
        }
    });
}

fn allowed(url: &tauri::Url) -> bool {
    url.username().is_empty()
        && url.password().is_none()
        && ((url.scheme() == "http"
            && url.host_str() == Some("127.0.0.1")
            && url.port() == Some(8765)
            && url.path() == "/")
            || (url.scheme() == "tauri"
                && url.host_str() == Some("localhost")
                && matches!(url.path(), "/" | "/index.html")))
}

fn workspace_script(label: &str) -> String {
    format!(
        r#"Object.defineProperty(window, "__PANOPTICAT_DESKTOP__", {{value: {label}}});
        if (window.location.origin === "http://127.0.0.1:8765") {{
            window.addEventListener("DOMContentLoaded", () => {{
                let previous;
                const syncTheme = () => {{
                    if (!document.hasFocus()) return;
                    const theme = document.documentElement.classList.contains("light") ? "light" : "dark";
                    if (theme === previous) return;
                    previous = theme;
                    window.location.assign("/__panopticat/theme#" + theme);
                }};
                new MutationObserver(syncTheme).observe(document.documentElement, {{
                    attributes: true,
                    attributeFilter: ["class"]
                }});
                window.addEventListener("focus", () => {{
                    previous = undefined;
                    syncTheme();
                }});
                syncTheme();
            }}, {{once: true}});
        }}"#,
        label = Value::String(label.into())
    )
}

fn window(app: &AppHandle, label: &str) -> tauri::Result<()> {
    let url = WebviewUrl::App("index.html".into());
    let graph = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let graph_title = graph.clone();
    let action_app = app.clone();
    let action_window = label.to_owned();
    let w = WebviewWindowBuilder::new(app, label, url)
        .initialization_script(workspace_script(label))
        .on_document_title_changed(move |_, title| {
            graph_title.store(title == "Panopticat · Graph", Ordering::Relaxed)
        })
        .title("Panopticat")
        .inner_size(1280., 840.)
        .min_inner_size(640., 460.)
        .on_navigation(move |url| {
            if allowed(url) {
                return true;
            }
            if url.path().starts_with("/__panopticat/") {
                if let Some(window) = action_app.get_webview_window(&action_window) {
                    let target = url.clone();
                    let _ = action_app
                        .run_on_main_thread(move || desktop_actions::tab_action(window, &target));
                }
            }
            false
        })
        .on_page_load(|_, load| {
            if std::env::var_os("PANOPTICAT_TIMING").is_some()
                && load.event() == tauri::webview::PageLoadEvent::Finished
            {
                eprintln!(
                    "page-ready {}",
                    if load.url().scheme() == "http" {
                        "http"
                    } else {
                        "offline"
                    }
                );
            }
        })
        .on_download(|_, _| false)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .disable_drag_drop_handler()
        .build()?;
    // Keep native accelerators registered, but use an on-demand menu in every window.
    #[cfg(not(target_os = "macos"))]
    w.hide_menu()?;
    #[cfg(target_os = "linux")]
    {
        use gtk::{gdk, glib::Propagation, prelude::*};
        // WebKitGTK may zoom its entire surface before DOM gesture events.
        // Forward only numeric touchpad coordinates and cumulative scale.
        let handle = app.clone();
        let name = label.to_owned();
        w.with_webview(move |webview| {
            webview.inner().connect_event(move |_,event|{
                let Some(pinch)=event.downcast_ref::<gdk::EventTouchpadPinch>() else {return Propagation::Proceed};
                if !graph.load(Ordering::Relaxed) || pinch.n_fingers()!=2 {return Propagation::Proceed;}
                let (x,y)=pinch.position();
                let scale=pinch.scale();
                let phase=pinch.as_ref().phase;
                if x.is_finite() && y.is_finite() && scale.is_finite() {
                    if let Some(window)=handle.get_webview_window(&name) {
                        let _=window.eval(format!("window.dispatchEvent(new CustomEvent('panopticat-pinch',{{detail:[{phase},{x},{y},{scale}]}}))"));
                    }
                }
                Propagation::Stop
            });
        })?;
    }
    enter(w);
    Ok(())
}
fn focus(window: &tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

fn last_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    FOCUSED
        .lock()
        .ok()
        .and_then(|label| app.get_webview_window(label.as_deref()?))
        .or_else(|| app.get_webview_window("main"))
        .or_else(|| app.webview_windows().into_values().next())
}

fn reveal_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        focus(&w);
    } else {
        let _ = window(app, "main");
    }
}

fn reveal(app: &AppHandle) {
    if let Some(w) = last_window(app) {
        focus(&w);
    } else {
        reveal_main(app);
    }
}

fn next_window(app: &AppHandle) {
    let mut windows: Vec<_> = app.webview_windows().into_values().collect();
    windows.sort_by(|a, b| a.label().cmp(b.label()));
    if windows.is_empty() {
        reveal_main(app);
        return;
    }
    let next = last_window(app)
        .and_then(|last| windows.iter().position(|w| w.label() == last.label()))
        .map_or(0, |index| (index + 1) % windows.len());
    focus(&windows[next]);
}

fn notify(app: &AppHandle, text: &str) {
    let _ = app
        .notification()
        .builder()
        .title("Panopticat")
        .body(text)
        .show();
}
fn service(app: AppHandle, verb: &'static str) {
    thread::spawn(move || {
        if !cfg!(target_os = "linux") {
            return;
        }
        let info = health();
        if verb == "start" && info.is_some() {
            reveal(&app);
            return;
        }
        if verb != "start" {
            let Some(status) = info else {
                notify(&app, "Служба недоступна или несовместима");
                return;
            };
            let text = format!(
                "{} · активных задач {} · в очереди {}. Работа может прерваться. Продолжить?",
                verb, status["active"], status["queued"]
            );
            if !app
                .dialog()
                .message(text)
                .buttons(MessageDialogButtons::YesNo)
                .blocking_show()
            {
                return;
            }
        }
        let success = Command::new("/usr/bin/systemctl")
            .args(["--user", verb, "panopticat.service"])
            .status()
            .is_ok_and(|s| s.success());
        if !success {
            notify(&app, "Ошибка управления службой");
            return;
        }
        if verb != "stop" {
            for _ in 0..24 {
                thread::sleep(Duration::from_millis(500));
                if health().is_some() {
                    connect(&app);
                    return;
                }
            }
            notify(&app, "Служба ещё не готова")
        }
    });
}
fn connect(app: &AppHandle) {
    if health().is_none() {
        return;
    }
    for w in app.webview_windows().values() {
        enter(w.clone());
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app,_,_| reveal(app)))
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::SIZE|StateFlags::POSITION|StateFlags::MAXIMIZED).with_filter(|name|name=="main").build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app|{
            app.set_theme(Some(Theme::Dark));
            let service_menu = SubmenuBuilder::new(app, "Служба")
                .text("health", "Состояние службы")
                .text("connect", "Переподключиться")
                .separator()
                .text("start", "Запустить")
                .text("restart", "Перезапустить")
                .text("stop", "Остановить")
                .build()?;
            let new_window = MenuItemBuilder::with_id("new", "Новое окно")
                .accelerator("CmdOrCtrl+Shift+W")
                .build(app)?;
            let next_window = MenuItemBuilder::with_id("next", "Следующее окно")
                .accelerator("CmdOrCtrl+Alt+PageDown")
                .build(app)?;
            let windows = SubmenuBuilder::new(app, "Окна и приложение")
                .item(&new_window)
                .text("main", "Главное окно")
                .item(&next_window)
                .separator()
                .text("hide", "Свернуть все окна")
                .text("folder", "Найти папку проекта")
                .separator()
                .text("exit", "Выйти")
                .build()?;
            app.set_menu(MenuBuilder::new(app).item(&windows).item(&service_menu).build()?)?;
            let activity = MenuItemBuilder::with_id("tray-activity", "Проверка службы…")
                .enabled(false)
                .build(app)?;
            if let Some(icon) = app.default_window_icon() {
                let menu = MenuBuilder::new(app)
                    .text("show", "Показать Panopticat")
                    .item(&activity)
                    .separator()
                    .text("tray-new", "Новое окно")
                    .text("tray-health", "Состояние службы")
                    .separator()
                    .text("tray-exit", "Выйти")
                    .build()?;
                let _ = TrayIconBuilder::new()
                    .icon(icon.clone())
                    .menu(&menu)
                    .tooltip("Panopticat")
                    .build(app);
            }
            window(app.handle(), "main")?;
            let handle=app.handle().clone();
            thread::spawn(move||{
                let mut generation=health().map(|s|s["generation"].clone());
                let mut connected=generation.is_some();
                let mut last=None;
                loop{
                    thread::sleep(Duration::from_secs(if connected{12}else{4}));
                    let status = health();
                    let tray_status = status.as_ref().map_or_else(
                        || "Служба недоступна".to_owned(),
                        |s| format!("Активных {} · в очереди {}", s["active"], s["queued"]),
                    );
                    let _ = activity.set_text(tray_status);
                    let next=status.as_ref().map(|s|s["generation"].clone());
                    if connected && next==generation && next.as_ref().is_some_and(|v|!v.is_null()){
                        for w in handle.webview_windows().values() {
                            if w.url().is_ok_and(|url|url.scheme()=="tauri"){enter(w.clone());}
                        }
                    }
                    if generation!=next{
                        generation=next;
                        connected=status.is_some();
                        if connected{connect(&handle);notify(&handle,"Соединение восстановлено");}
                        else{notify(&handle,"Нет соединения со службой");}
                    }
                    if let Some(status)=status{
                        if let Some(n)=status["alerts"].as_u64(){
                            if last.is_some_and(|prev| n>prev){notify(&handle,"Новые события задач · откройте журнал");}
                            last=Some(n);
                        }
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Focused(true)) {
                if let Ok(mut label) = FOCUSED.lock() {
                    *label = Some(window.label().to_owned());
                }
            }
        })
        .on_menu_event(|app,event|{
            match event.id().as_ref(){
                "show"=>reveal(app),
                "main" => reveal_main(app),
                "next" => next_window(app),
                "exit" | "tray-exit" => app.exit(0),
                "new" | "tray-new" => {
                    let _ = window(app, &format!("window-{}", WINDOW.fetch_add(1, Ordering::Relaxed)));
                }
                "hide" => {
                    for window in app.webview_windows().values() {
                        let _ = window.minimize();
                    }
                }
                "start"=>service(app.clone(),"start"),
                "stop"=>service(app.clone(),"stop"),
                "restart"=>service(app.clone(),"restart"),
                "connect"=>connect(app),
                "health" | "tray-health" => {
                    let text=match health(){
                        Some(s)=>format!("API v1 · активных задач {} · в очереди {}",s["active"],s["queued"]),
                        None=>"Служба недоступна или несовместима".into()
                    };
                    app.dialog().message(text).show(|_|{});
                },
                "folder"=>{
                    let handle=app.clone();
                    app.dialog().file().pick_folder(move|folder|{
                        let Some(path)=folder.and_then(|f| f.into_path().ok()) else{return};
                        if let Some(name)=path.file_name().and_then(|n|n.to_str()){
                            if let Some(w)=last_window(&handle){
                                let _=w.eval(format!("window.dispatchEvent(new CustomEvent('panopticat-folder',{{detail:{}}}))",Value::String(name.into())));
                            }
                        }
                    });
                },
                _=>()
            }
        })
        .run(tauri::generate_context!()).expect("desktop runtime");
}
#[cfg(test)]
mod tests {
    #[test]
    fn native_cookie_is_scoped() {
        let cookie = super::session_cookie(&serde_json::json!({"cookie":"q".repeat(43)})).unwrap();
        assert_eq!(cookie.domain(), Some("127.0.0.1"));
        assert_eq!(cookie.path(), Some("/api"));
        assert_eq!(cookie.http_only(), Some(true));
        assert_eq!(
            cookie.same_site(),
            Some(tauri::webview::cookie::SameSite::Strict)
        );
        assert!(super::session_cookie(&serde_json::json!({"cookie":";".repeat(43)})).is_none());
    }
    #[test]
    fn navigation_is_pinned() {
        for value in [
            "https://example.com/",
            "file:///etc/hosts",
            "http://127.0.0.1:8766/",
            "http://127.0.0.1:8765/api/session",
            "http://localhost:8765/",
        ] {
            assert!(!super::allowed(&value.parse().unwrap()))
        }
        assert!(super::allowed(&super::URL.parse().unwrap()));
    }
}
