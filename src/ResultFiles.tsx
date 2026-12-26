import { useEffect, useId, useRef, useState } from "react";
import { Copy, FileText, Files, X } from "lucide-react";
import { type T } from "./api";
import { useSnapshot } from "./centerApi";
import "./resultFiles.css";

const changes = {
  created: ["Создан", "Created"],
  modified: ["Изменён", "Modified"],
  deleted: ["Удалён", "Deleted"],
} as const;

export type ResultFileList = Record<keyof typeof changes, string[]>;

type ResultFile = { name: string; change: keyof typeof changes };

type Preview = {
  revision: string | null;
  status: "TEXT" | "BINARY" | "TOO_LARGE" | "UNAVAILABLE" | "STALE";
  change?: keyof typeof changes;
  content?: string;
};

const messages: Record<Exclude<Preview["status"], "TEXT">, [string, string]> = {
  BINARY: ["У файла нет текстового представления.", "This file is not text."],
  TOO_LARGE: [
    "Файл превышает лимит предпросмотра в 64 КиБ.",
    "This file exceeds the 64 KiB preview limit.",
  ],
  UNAVAILABLE: ["Предпросмотр недоступен.", "Preview unavailable."],
  STALE: [
    "Результат изменился. Откройте файл из новой версии.",
    "The result changed. Open the file from the new version.",
  ],
};

function FileDialog({
  items,
  task,
  project,
  revision,
  manage,
  close,
  t,
}: {
  items: ResultFile[];
  task: string;
  project: string;
  revision: string;
  manage: boolean;
  close: () => void;
  t: T;
}) {
  const multiple = items.length > 1;
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [path, setPath] = useState(items.length === 1 ? items[0].name : "");
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const selected = items.find((file) => file.name === path);
  const selectedPaths = items.filter(({ name }) => checked.includes(name));
  const visible = items.filter(({ name }) =>
    name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const preview = useSnapshot<Preview>(
    selected && manage
      ? "result-files/" +
          encodeURIComponent(project) +
          "/" +
          encodeURIComponent(task) +
          "?" +
          new URLSearchParams({ path, revision })
      : "",
  );
  const data = preview.data;
  const content =
    data?.status === "TEXT" && data.revision === revision && !preview.error
      ? data.content
      : undefined;
  function select(name: string) {
    setPath(name);
    setNotice("");
  }
  async function copy(value: string) {
    let written = false;
    try {
      await navigator.clipboard.writeText(value);
      written = true;
    } catch {
      const current = dialog.current;
      if (current?.open) {
        const focused = document.activeElement;
        const field = document.createElement("textarea");
        field.className = "result-files-clipboard";
        field.value = value;
        field.readOnly = true;
        current.append(field);
        try {
          field.select();
          written = document.execCommand("copy");
        } catch {
          written = false;
        } finally {
          field.remove();
          if (focused instanceof HTMLElement) focused.focus();
        }
      }
    }
    setNotice(
      written
        ? t("Скопировано", "Copied")
        : t("Не удалось скопировать", "Could not copy"),
    );
  }

  return (
    <dialog
      className="result-files-dialog"
      ref={dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="result-files-title">
        <h3 id={title}>{t("Файлы результата", "Result files")}</h3>
        <span className="spacer" />
        <code title={revision}>{revision.slice(0, 10)}</code>
        <button
          type="button"
          aria-label={t("Закрыть файлы результата", "Close result files")}
          onClick={close}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div
        className={
          multiple ? "result-files-layout multiple" : "result-files-layout"
        }
      >
        {multiple && (
          <section className="result-file-picker">
            <input
              autoFocus
              type="search"
              aria-label={t(
                "Поиск по файлам результата",
                "Search result files",
              )}
              placeholder={t("Поиск по пути", "Search by path")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <ul className="result-file-list">
              {visible.map(({ name, change }) => (
                <li key={name}>
                  <input
                    type="checkbox"
                    checked={checked.includes(name)}
                    aria-label={t("Выбрать путь", "Select path") + " " + name}
                    onChange={(event) => {
                      const pick = event.target.checked;
                      setChecked((paths) =>
                        pick
                          ? [...paths, name]
                          : paths.filter((p) => p !== name),
                      );
                      setNotice("");
                    }}
                  />
                  <button
                    className="result-file-row"
                    type="button"
                    aria-pressed={name === path}
                    onClick={() => select(name)}
                  >
                    <FileText size={14} aria-hidden="true" />
                    <span title={name}>{name}</span>
                    <span className="result-file-change">
                      {t(changes[change][0], changes[change][1])}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!visible.length && (
              <p>{t("Файлы не найдены.", "No files found.")}</p>
            )}
            <button
              type="button"
              disabled={!selectedPaths.length}
              onClick={() =>
                void copy(selectedPaths.map(({ name }) => name).join("\n"))
              }
            >
              <Copy size={14} aria-hidden="true" />
              {t("Копировать пути", "Copy paths")} · {selectedPaths.length}
            </button>
          </section>
        )}
        <section
          className="result-file-preview"
          aria-label={t("Текст файла", "File text")}
        >
          {selected ? (
            <>
              <div className="result-file-heading">
                <strong title={path}>{path}</strong>
                <span className="result-file-change">
                  {t(changes[selected.change][0], changes[selected.change][1])}
                </span>
              </div>
              <div className="row wrap">
                <button type="button" onClick={() => void copy(path)}>
                  <Copy size={14} aria-hidden="true" />{" "}
                  {t("Копировать путь", "Copy path")}
                </button>
                {content !== undefined && (
                  <button type="button" onClick={() => void copy(content)}>
                    <Copy size={14} aria-hidden="true" />{" "}
                    {t("Копировать текст", "Copy text")}
                  </button>
                )}
              </div>
              {selected.change === "deleted" && (
                <small>
                  {t("Содержимое до удаления", "Contents before deletion")}
                </small>
              )}
              {!manage ? (
                <p>
                  {t(
                    "Просмотр текста доступен оператору.",
                    "An operator can view the file text.",
                  )}
                </p>
              ) : preview.error ? (
                <p role="status">{t(...messages.UNAVAILABLE)}</p>
              ) : !data ? (
                <p role="status">{t("Загрузка файла…", "Loading file…")}</p>
              ) : data.revision !== revision ? (
                <p role="status">{t(...messages.STALE)}</p>
              ) : data.status !== "TEXT" ? (
                <p role="status">{t(...messages[data.status])}</p>
              ) : (
                <pre key={path} tabIndex={0}>
                  {data.content || t("Пустой файл", "Empty file")}
                </pre>
              )}
            </>
          ) : (
            <p>
              {t("Выберите файл для просмотра.", "Select a file to preview.")}
            </p>
          )}
        </section>
      </div>
      {notice && (
        <p className="result-files-notice" role="status">
          {notice}
        </p>
      )}
    </dialog>
  );
}

export function ResultFiles({
  files,
  task,
  project,
  revision,
  manage,
  t,
}: {
  files: ResultFileList;
  task: string;
  project: string;
  revision: string;
  manage: boolean;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  const items = (Object.keys(changes) as (keyof typeof changes)[]).flatMap(
    (change) => (files[change] || []).map((name) => ({ change, name })),
  );
  if (!items.length) return null;
  const single = items.length === 1 ? items[0] : null;
  return (
    <section
      className="result-files"
      aria-label={t("Файлы результата", "Result files")}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        className="open-result-files"
        onClick={() => setOpen(true)}
      >
        {single ? (
          <FileText size={16} aria-hidden="true" />
        ) : (
          <Files size={16} aria-hidden="true" />
        )}
        <span>{single ? single.name : t("Открыть файлы", "Open files")}</span>
        {!single && <span className="result-file-change">{items.length}</span>}
      </button>
      {open && (
        <FileDialog
          items={items}
          task={task}
          project={project}
          revision={revision}
          manage={manage}
          close={() => setOpen(false)}
          t={t}
        />
      )}
    </section>
  );
}
