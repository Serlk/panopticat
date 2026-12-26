import { useEffect, useRef, useState } from "react";
import { Search, Terminal, X } from "lucide-react";
import { type Data, type T, api } from "./api";
import { searchMatcher } from "./filter";
import { Picker } from "./Picker";
import "./palette.css";

export function Palette({
  project,
  data,
  labels,
  t,
  go,
  select,
  create,
  manage,
}: {
  project: string;
  data: Data;
  labels: string[];
  t: T;
  go: (project: string, page: number) => void;
  select: (id: string) => void;
  create: () => void;
  manage: boolean;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const [terminal, setTerminal] = useState(false);
  const [task, setTask] = useState("");
  const [index, setIndex] = useState("-1");
  const [output, setOutput] = useState("");
  const jobs = data.tasks.filter(
    (x) => x.source === "worker" && (x.artifacts || x.tests.length),
  );
  const job = jobs.find((x) => x.task_id === task);
  const open = () => {
    show(true);
    setQ("");
    setCursor(0);
    setTerminal(false);
    box.current?.showModal();
    requestAnimationFrame(() => box.current?.querySelector("input")?.focus());
  };
  const close = () => {
    box.current?.close();
    setTerminal(false);
    setOutput("");
  };
  useEffect(() => {
    if (!terminal || !job) return;
    let alive = true;
    setOutput("…");
    api("output/" + job.task_id + "?index=" + index)
      .then((r) => {
        if (alive) setOutput(r.output || "—");
      })
      .catch(() => {
        if (alive) setOutput(t("Данные недоступны", "Not available"));
      });
    return () => {
      alive = false;
    };
  }, [index, terminal, job?.task_id, t]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        document.querySelector(".drawer,dialog[open]")
      )
        return;
      if (e.code === "KeyK") {
        e.preventDefault();
        open();
      }
      if (e.code === "KeyN" && e.shiftKey && manage) {
        e.preventDefault();
        create();
      }
    }
    const folder = (e: Event) => {
      if (document.querySelector(".drawer,dialog[open]")) return;
      const name = (e as CustomEvent).detail;
      if (typeof name === "string") {
        open();
        setQ(name);
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("panopticat-folder", folder);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("panopticat-folder", folder);
    };
  }, [manage, create]);
  const [visible, show] = useState(false);
  const match = searchMatcher(q);
  const choices =
    !visible || terminal
      ? []
      : [
          ...(manage
            ? [
                {
                  name: t("Новая задача", "New task"),
                  hint: "Ctrl ⇧ N",
                  run: () => {
                    close();
                    create();
                  },
                },
              ]
            : []),
          {
            name: t("Вывод команд и проверок", "Command and test output"),
            hint: "Terminal",
            run: () => {
              setTask(jobs[0]?.task_id || "");
              setIndex("-1");
              setTerminal(true);
            },
          },
          ...labels.map((name, i) => ({
            name,
            hint: t("Раздел", "Page"),
            run: () => {
              close();
              go(project, i);
            },
          })),
          ...data.projects.map((x) => ({
            name: x.name,
            hint: x.root + " · " + x.id,
            run: () => {
              close();
              go(x.id, 1);
            },
          })),
          ...data.tasks.map((x) => ({
            name: x.title,
            hint: x.project + " · " + x.task_id,
            run: () => {
              close();
              go(x.project, 4);
              select(x.task_id);
            },
          })),
        ]
          .filter((x) => match(x.name, x.hint))
          .slice(0, 70);
  const pos = Math.min(cursor, choices.length - 1);
  useEffect(() => {
    box.current
      ?.querySelector("[data-pointed=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [pos, q]);
  return (
    <>
      <button
        className="palette-trigger"
        aria-label={t("Команды и поиск", "Commands and search")}
        title="Ctrl+K"
        onClick={open}
      >
        <Search size={16} />
        <span>Ctrl K</span>
      </button>
      <dialog
        ref={box}
        className="command-palette"
        aria-label={t("Команды", "Commands")}
        onClose={() => {
          show(false);
          setTerminal(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
      >
        <div className="row">
          {terminal ? (
            <>
              <Terminal size={18} />
              {t("Вывод в режиме чтения", "Read-only output")}
            </>
          ) : (
            <>
              <Search size={17} />
              <input
                autoFocus
                aria-label={t("Глобальный поиск", "Global search")}
                placeholder={t(
                  "Раздел, проект, задача…",
                  "Page, project, task…",
                )}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setCursor(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    choices[pos]?.run();
                  }
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    setCursor(
                      Math.max(
                        0,
                        Math.min(
                          choices.length - 1,
                          pos + (e.key === "ArrowUp" ? -1 : 1),
                        ),
                      ),
                    );
                  }
                }}
              />
            </>
          )}
          <span className="spacer" />
          <button onClick={close} aria-label={t("Закрыть", "Close")}>
            <X size={15} />
          </button>
        </div>
        {terminal ? (
          <>
            {!!jobs.length ? (
              <>
                <Picker
                  t={t}
                  label={t("Запуск", "Run")}
                  value={task}
                  onChange={(id) => {
                    setTask(id);
                    setIndex("-1");
                  }}
                  options={jobs.map((j) => ({
                    value: j.task_id,
                    label: j.title,
                    detail: j.project + " · " + j.task_id,
                  }))}
                />
                <Picker
                  t={t}
                  value={index}
                  label={t("Вывод", "Output")}
                  onChange={setIndex}
                  options={[
                    { value: "-1", label: t("Проверки", "Tests") },
                    ...Array.from({ length: job?.artifacts || 0 }, (_, i) => ({
                      value: String(i),
                      label: t("Команда ", "Command ") + (i + 1),
                    })),
                  ]}
                />
                <pre>{output}</pre>
              </>
            ) : (
              <p>{t("Нет сохранённых результатов", "No recorded output")}</p>
            )}
          </>
        ) : (
          <div className="palette-results">
            {choices.map((x, i) => (
              <button key={i} data-pointed={pos === i} onClick={x.run}>
                {x.name}
                <small>{x.hint}</small>
              </button>
            ))}
            {!choices.length && <p>{t("Ничего не найдено", "No matches")}</p>}
          </div>
        )}
      </dialog>
    </>
  );
}
