import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  RefreshCw,
  X,
} from "lucide-react";
import { type T } from "./api";
import { useSnapshot } from "./centerApi";
import "./projectFiles.css";

type Files = {
  revision: string;
  files: { path: string; size: number }[];
  next_offset: number | null;
};

type Preview = {
  revision: string;
  status: "TEXT" | "BINARY" | "TOO_LARGE" | "UNAVAILABLE" | "STALE";
  content?: string;
};

function Browse({ project, t }: { project: string; t: T }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [pin, setPin] = useState("");
  const [path, setPath] = useState("");
  const base = "project-files/" + encodeURIComponent(project);
  const listing = useSnapshot<Files | { status: "STALE" }>(
    base +
      "?" +
      new URLSearchParams({
        q: filter,
        offset: String(offset),
        ...(pin ? { revision: pin } : {}),
      }),
  );
  const files =
    listing.data && "files" in listing.data ? listing.data : undefined;
  const preview = useSnapshot<Preview>(
    path && files
      ? base + "?" + new URLSearchParams({ path, revision: files.revision })
      : "",
  );
  const status = preview.data?.status;
  function refresh() {
    setPath("");
    setPin("");
    setOffset(0);
    listing.refresh();
  }
  return (
    <div className="project-files-body">
      <form
        className="row wrap"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter(query.trim());
          setPin("");
          setOffset(0);
          setPath("");
        }}
      >
        <input
          aria-label={t("Поиск по пути", "Search paths")}
          placeholder={t("Имя файла или путь", "File name or path")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={160}
        />
        <button type="submit">{t("Найти", "Find")}</button>
        <button
          type="button"
          onClick={refresh}
          aria-label={t("Обновить список", "Refresh files")}
        >
          <RefreshCw size={15} />
        </button>
      </form>
      {files ? (
        <>
          <small>
            {t("Снимок HEAD", "HEAD snapshot")}{" "}
            <code title={files.revision}>{files.revision.slice(0, 10)}</code> ·{" "}
            {t("Только файлы из коммита", "Committed files only")}
          </small>
          {files.files.length ? (
            <ul className="project-file-list">
              {files.files.map((file) => (
                <li key={file.path}>
                  <button
                    type="button"
                    aria-pressed={path === file.path}
                    onClick={() => setPath(file.path)}
                  >
                    <FileText size={14} />
                    <span title={file.path}>{file.path}</span>
                    <small>
                      {file.size.toLocaleString()} {t("Б", "B")}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("Нет подходящих файлов", "No matching files")}</p>
          )}
          {(offset > 0 || files.next_offset !== null) && (
            <div className="row project-files-pager">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => {
                  setPin(files.revision);
                  setOffset(Math.max(0, offset - 40));
                  setPath("");
                }}
                aria-label={t("Назад", "Previous")}
              >
                <ChevronLeft size={16} />
              </button>
              <small>{Math.floor(offset / 40) + 1}</small>
              <button
                type="button"
                disabled={files.next_offset === null}
                onClick={() => {
                  setPin(files.revision);
                  setOffset(files.next_offset ?? offset);
                  setPath("");
                }}
                aria-label={t("Далее", "Next")}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      ) : (
        <p role="status">
          {listing.data && "status" in listing.data
            ? t(
                "HEAD изменился. Обновите список файлов.",
                "HEAD changed. Refresh the file list.",
              )
            : listing.error
              ? t(
                  "Файлы недоступны для этого проекта.",
                  "Files are unavailable for this project.",
                )
              : t("Читаем список Git…", "Reading Git files…")}
        </p>
      )}
      {path && files && (
        <section className="project-file-preview">
          <div className="row">
            <strong title={path}>{path}</strong>
            <button
              type="button"
              onClick={() => setPath("")}
              aria-label={t("Закрыть файл", "Close file")}
            >
              <X size={15} />
            </button>
          </div>
          {status === "TEXT" && preview.data?.revision === files.revision ? (
            <pre>{preview.data.content || t("Пустой файл", "Empty file")}</pre>
          ) : (
            <p role="status">
              {preview.error === "403"
                ? t(
                    "Для чтения содержимого нужен управляющий доступ.",
                    "A control session can view file contents.",
                  )
                : status === "STALE"
                  ? t(
                      "HEAD изменился. Обновите список файлов.",
                      "HEAD changed. Refresh the file list.",
                    )
                  : status === "BINARY"
                    ? t(
                        "Предпросмотр доступен для текста UTF-8.",
                        "Preview supports UTF-8 text.",
                      )
                    : status === "TOO_LARGE"
                      ? t(
                          "Размер файла превышает 64 КиБ.",
                          "The file exceeds 64 KiB.",
                        )
                      : status || preview.error
                        ? t("Содержимое недоступно.", "Contents unavailable.")
                        : t("Читаем файл…", "Reading file…")}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export default function ProjectFiles({
  project,
  t,
}: {
  project: string;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="project-files"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <FolderOpen size={16} />
        {t("Файлы проекта", "Project files")}
      </summary>
      {open && <Browse key={project} project={project} t={t} />}
    </details>
  );
}
