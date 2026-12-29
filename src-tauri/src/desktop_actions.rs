use serde_json::Value;
use std::{
    io::{self, Write},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
    thread,
};
use tauri::{Theme, Url, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

const REPORT_LIMIT: usize = 128;
const MAX_FRAGMENT: usize = 96 * 1024;
const KIMI_CONSOLE: &str = "https://www.kimi.ai/code/console";
static BUSY: AtomicBool = AtomicBool::new(false);

#[derive(Debug, PartialEq)]
enum Action {
    Report(Option<Vec<u8>>),
    KimiConsole,
    Menu,
    Theme(Theme),
}

fn parse_action(url: &Url) -> Option<Action> {
    if url.origin() != super::URL.parse::<Url>().ok()?.origin()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
    {
        return None;
    }
    match (url.path(), url.fragment()) {
        ("/__panopticat/kimi-console", None) => Some(Action::KimiConsole),
        ("/__panopticat/menu", None) => Some(Action::Menu),
        ("/__panopticat/theme", Some("dark")) => Some(Action::Theme(Theme::Dark)),
        ("/__panopticat/theme", Some("light")) => Some(Action::Theme(Theme::Light)),
        ("/__panopticat/report", fragment) => {
            Some(Action::Report(fragment.and_then(validated_report)))
        }
        _ => None,
    }
}

fn decode_fragment(fragment: &str) -> Option<Vec<u8>> {
    if fragment.len() > MAX_FRAGMENT {
        return None;
    }
    let mut decoded = Vec::with_capacity(fragment.len());
    let mut bytes = fragment.bytes();
    while let Some(b) = bytes.next() {
        let b = if b == b'%' {
            let hi = char::from(bytes.next()?).to_digit(16)?;
            let lo = char::from(bytes.next()?).to_digit(16)?;
            (hi * 16 + lo) as u8
        } else {
            b
        };
        decoded.push(b);
    }
    Some(decoded)
}

fn task_id(id: &str) -> bool {
    let candidate = id
        .strip_prefix("card-")
        .or_else(|| id.strip_prefix("turn-"))
        .unwrap_or(id);
    [3, 8, 12, 32].contains(&candidate.len()) && candidate.bytes().all(|b| b.is_ascii_hexdigit())
}

fn validated_report(fragment: &str) -> Option<Vec<u8>> {
    let rows = serde_json::from_slice::<Vec<Value>>(&decode_fragment(fragment)?).ok()?;
    if rows.len() > REPORT_LIMIT {
        return None;
    }
    for row in &rows {
        if row.as_object()?.len() != 5
            || !task_id(row["id"].as_str()?)
            || !matches!(
                row["status"].as_str()?,
                "CREATED"
                    | "READY"
                    | "QUEUED"
                    | "RUNNING"
                    | "IN_PROGRESS"
                    | "REVIEW_PENDING"
                    | "CHANGES_REQUESTED"
                    | "APPROVED"
                    | "APPLYING"
                    | "APPLIED"
                    | "COMPLETED"
                    | "PROPOSAL_ACCEPTED"
                    | "REJECTED"
                    | "FAILED"
                    | "CANCELLED"
                    | "BLOCKED"
                    | "STALE"
                    | "WAITING_FOR_PROVIDER"
                    | "UNKNOWN"
            )
            || !matches!(
                row["owner"].as_str()?,
                "codex" | "kimi" | "strata" | "llama" | "auto" | "unassigned" | "other"
            )
            || !(0.0..=315_576_000.0).contains(&row["seconds"].as_f64()?)
            || row["iterations"].as_u64()? > 1_000_000
        {
            return None;
        }
    }
    serde_json::to_vec_pretty(&rows).ok()
}

fn write_report(path: &Path, report: &[u8]) -> io::Result<()> {
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
    {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "expected JSON"));
    }
    let mut options = std::fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    // The operator selects the path. Create a new file without following its
    // final component or replacing an existing report.
    let mut file = options.write(true).create_new(true).open(path)?;
    file.write_all(report)?;
    file.write_all(b"\n")?;
    file.sync_all()
}

fn event(window: &WebviewWindow, name: &'static str, result: &'static str) {
    let _ = window.eval(format!(
        "window.dispatchEvent(new CustomEvent({:?}, {{detail: {:?}}}))",
        name, result
    ));
}

fn finish(window: &WebviewWindow, name: &'static str, result: &'static str) {
    BUSY.store(false, Ordering::Release);
    event(window, name, result);
}

fn save_report(window: WebviewWindow, report: Vec<u8>) {
    window
        .dialog()
        .file()
        .set_title("Сохранить отчёт Panopticat")
        .set_parent(&window)
        .set_file_name("panopticat-report.json")
        .add_filter("JSON", &["json"])
        .save_file(move |selection| {
            let Some(selection) = selection else {
                finish(&window, "panopticat-report", "cancelled");
                return;
            };
            thread::spawn(move || {
                let saved = selection
                    .into_path()
                    .is_ok_and(|path| write_report(&path, &report).is_ok());
                finish(
                    &window,
                    "panopticat-report",
                    if saved { "saved" } else { "failed" },
                );
                if !saved {
                    window
                        .dialog()
                        .message("Не удалось сохранить отчёт. Выберите новое имя файла с расширением .json.")
                        .parent(&window)
                        .show(|_| {});
                }
            });
        });
}

#[cfg(target_os = "linux")]
fn launch_console() -> bool {
    gtk::gio::AppInfo::launch_default_for_uri(KIMI_CONSOLE, None::<&gtk::gio::AppLaunchContext>)
        .is_ok()
}

#[cfg(not(target_os = "linux"))]
fn launch_console() -> bool {
    false
}

fn open_console(window: WebviewWindow) {
    let prompt = format!("Открыть консоль Kimi в системном браузере?\n{KIMI_CONSOLE}");
    window
        .dialog()
        .message(prompt)
        .title("Консоль Kimi")
        .parent(&window)
        .buttons(MessageDialogButtons::YesNo)
        .show(move |confirmed| {
            let result = if !confirmed {
                "cancelled"
            } else if launch_console() {
                "opened"
            } else {
                "failed"
            };
            finish(&window, "panopticat-console", result);
        });
}

// GTK's positionless context menu uses the root window. On Wayland that
// window is not a valid popup parent. Use the focused toplevel and coordinates
// in logical pixels relative to its own GDK surface, also for HiDPI.
#[cfg(target_os = "linux")]
fn menu_position(window: &WebviewWindow) -> tauri::LogicalPosition<i32> {
    use gtk::prelude::*;
    let pointer = window.gtk_window().ok().and_then(|gtk_window| {
        let surface = gtk_window.window()?;
        let device = surface.display().default_seat()?.pointer()?;
        let (_, x, y, _) = surface.device_position(&device);
        (x >= 0 && x < surface.width() && y >= 0 && y < surface.height()).then_some((x, y))
    });
    let (x, y) = pointer.unwrap_or((24, 48));
    tauri::LogicalPosition::new(x, y)
}

pub fn tab_action(window: WebviewWindow, url: &Url) {
    let Some(action) = parse_action(url) else {
        return;
    };
    if !window.url().is_ok_and(|current| {
        super::allowed(&current) && (current.scheme() == "http" || action == Action::Menu)
    }) || !window.is_focused().unwrap_or(false)
    {
        return;
    }
    let event_name = match &action {
        // The page can open a menu only. The operator selects an action in native UI.
        Action::Menu => {
            if let Some(menu) = window.menu() {
                #[cfg(target_os = "linux")]
                let opened = window.popup_menu_at(&menu, menu_position(&window));
                #[cfg(not(target_os = "linux"))]
                let opened = window.popup_menu(&menu);
                if opened.is_ok() {
                    return;
                }
            }
            window
                .dialog()
                .message("Не удалось открыть меню приложения")
                .parent(&window)
                .show(|_| {});
            return;
        }
        Action::Theme(theme) => {
            let _ = window.set_theme(Some(*theme));
            return;
        }
        Action::Report(None) => {
            event(&window, "panopticat-report", "failed");
            return;
        }
        Action::Report(Some(_)) => "panopticat-report",
        Action::KimiConsole => "panopticat-console",
    };
    if BUSY.swap(true, Ordering::AcqRel) {
        event(&window, event_name, "failed");
        return;
    }
    match action {
        Action::Report(Some(report)) => save_report(window, report),
        Action::KimiConsole => open_console(window),
        _ => unreachable!(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const REPORT: &str = "%5B%7B%22id%22%3A%22card-a14%22%2C%22status%22%3A%22QUEUED%22%2C%22owner%22%3A%22strata%22%2C%22seconds%22%3A0%2C%22iterations%22%3A0%7D%5D";

    #[test]
    fn menu_cannot_invoke_a_service_action() {
        let path = "http://127.0.0.1:8765/__panopticat/menu";
        assert_eq!(parse_action(&path.parse().unwrap()), Some(Action::Menu));
        for suffix in ["#stop", "?action=start", "/restart"] {
            assert_eq!(
                parse_action(&format!("{path}{suffix}").parse().unwrap()),
                None
            );
        }
    }

    #[test]
    fn privileged_targets_are_exact() {
        for target in [
            "https://example.com/__panopticat/kimi-console",
            "http://127.0.0.1:8766/__panopticat/kimi-console",
            "http://name@127.0.0.1:8765/__panopticat/kimi-console",
            "http://127.0.0.1:8765/__panopticat/kimi-console?x",
            "http://127.0.0.1:8765/__panopticat/kimi-console#wrong",
            "http://127.0.0.1:8765/__panopticat/theme#custom",
        ] {
            assert_eq!(parse_action(&target.parse().unwrap()), None);
        }
        let exact = "http://127.0.0.1:8765/__panopticat/kimi-console";
        assert_eq!(
            parse_action(&exact.parse().unwrap()),
            Some(Action::KimiConsole)
        );
        assert!(!crate::allowed(&exact.parse().unwrap()));
    }

    #[test]
    fn report_accepts_only_bounded_task_metadata() {
        let expected = json!([{"id":"card-a14","status":"QUEUED","owner":"strata","seconds":0,"iterations":0}]);
        let result = validated_report(REPORT).unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&result).unwrap(), expected);
        for (field, invalid) in [
            ("id", json!("/a/task")),
            ("status", json!("extra data")),
            ("owner", json!("alice")),
            ("seconds", json!(-1)),
            ("iterations", json!(1.5)),
            ("title", json!("untrusted")),
        ] {
            let mut rows = expected.clone();
            rows[0][field] = invalid;
            assert!(validated_report(&rows.to_string()).is_none());
        }
        let over = vec![expected[0].clone(); REPORT_LIMIT + 1];
        assert!(validated_report(&serde_json::to_string(&over).unwrap()).is_none());
        assert!(decode_fragment(&"a".repeat(MAX_FRAGMENT + 1)).is_none());
        assert!(decode_fragment("%0").is_none());
        assert!(decode_fragment("%w0").is_none());
    }

    #[test]
    fn saves_into_new_json_file() {
        use std::time::{SystemTime, UNIX_EPOCH};

        let directory = std::env::temp_dir().join(format!(
            "panopticat-report-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&directory).unwrap();
        let file = directory.join("report.json");
        let other = directory.join("not-json.txt");
        assert!(write_report(&other, b"[]").is_err());
        assert!(!other.exists());
        write_report(&file, b"[]").unwrap();
        assert!(write_report(&file, b"{}").is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"[]\n");
        #[cfg(unix)]
        {
            use std::os::unix::fs::{symlink, PermissionsExt};
            assert_eq!(
                std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
                0o600
            );
            let link = directory.join("link.json");
            symlink(&file, &link).unwrap();
            assert!(write_report(&link, b"{}").is_err());
            std::fs::remove_file(link).unwrap();
        }
        std::fs::remove_file(file).unwrap();
        std::fs::remove_dir(directory).unwrap();
    }
}
