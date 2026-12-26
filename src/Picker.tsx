import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import type { Project, T } from "./api";
import { searchMatcher } from "./filter";

type Option = {
  value: string;
  label: string;
  detail?: string;
  disabled?: boolean;
};

export function projectOptions(projects: Project[]): Option[] {
  return projects.map(({ id, name, root }) => ({
    value: id,
    label: name,
    detail: root,
  }));
}

export function numbers(first: number, last: number): Option[] {
  const step = first <= last ? 1 : -1;
  return Array.from({ length: Math.abs(last - first) + 1 }, (_, i) => {
    const value = String(first + i * step);
    return { value, label: value };
  });
}

// Keep search text separate from the committed value, even during live refreshes.
export function Picker({
  value,
  options,
  onChange,
  disabled,
  label,
  t,
}: {
  value: string | number;
  options: Option[];
  onChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
  t: T;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string>();
  const open = query !== null && !disabled;
  const selected = options.find((o) => o.value === String(value));
  const text = selected?.label ?? String(value);
  const caption =
    selected?.detail && options.some((o) => o !== selected && o.label === text)
      ? text + " · " + selected.detail
      : text;
  const matches = searchMatcher(query ?? "");
  const visible = open
    ? options.filter((o) => matches(o.label, o.value, o.detail))
    : [];
  const enabled = visible.filter((o) => !o.disabled);
  const term = query?.trim().toLowerCase();
  const active =
    enabled.find((o) => o.value === cursor) ??
    ((term &&
      enabled.find(
        (o) => o.value.toLowerCase() === term || o.label.toLowerCase() === term,
      )) ||
      enabled[0]);
  const activeId = active ? id + "-" + visible.indexOf(active) : undefined;
  function show() {
    if (!open) {
      setQuery("");
      setCursor(selected?.value);
    }
  }
  function close() {
    setQuery(null);
  }
  function choose(o: Option) {
    if (o.disabled || disabled) return;
    close();
    if (o.value !== String(value)) onChange(o.value);
  }

  useLayoutEffect(() => {
    if (disabled) close();
    if (!open) {
      if (field.current === document.activeElement) field.current?.select();
      return;
    }
    const input = field.current!;
    const popup = menu.current!;
    const viewport = window.visualViewport;
    function place() {
      const box = input.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const left = viewport?.offsetLeft ?? 0;
      const right =
        left + (viewport?.width ?? document.documentElement.clientWidth);
      const width = Math.min(Math.max(260, box.width), right - left - 16);
      if (
        box.bottom <= top ||
        box.top >= bottom ||
        box.left >= right ||
        box.right <= left
      ) {
        close();
        return;
      }
      const below = bottom - box.bottom - 12;
      const above = box.top - top - 12;
      const up = below < 240 && above > below;
      Object.assign(popup.style, {
        left: Math.max(left + 8, Math.min(box.left, right - width - 8)) + "px",
        width: width + "px",
        maxHeight: Math.min(320, Math.max(0, up ? above : below)) + "px",
        top: (up ? box.top - 4 : box.bottom + 4) + "px",
        transform: up ? "translateY(-100%)" : "",
      });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [open, disabled]);

  useLayoutEffect(() => {
    const popup = menu.current;
    const row = activeId && document.getElementById(activeId);
    if (!popup || !row) return;
    if (row.offsetTop < popup.scrollTop) popup.scrollTop = row.offsetTop;
    else if (
      row.offsetTop + row.offsetHeight >
      popup.scrollTop + popup.clientHeight
    )
      popup.scrollTop = row.offsetTop + row.offsetHeight - popup.clientHeight;
  }, [activeId, query]);

  return (
    <span className="picker">
      <input
        ref={field}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={open ? id : undefined}
        aria-activedescendant={activeId}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={t("Поиск…", "Search…")}
        title={open ? undefined : caption}
        size={Math.max(6, Math.min(caption.length, 26))}
        value={open ? query : caption}
        onFocus={(ev) => ev.currentTarget.select()}
        onClick={show}
        onBlur={close}
        onChange={(ev) => {
          setQuery(ev.currentTarget.value);
          setCursor(undefined);
        }}
        onKeyDown={(ev) => {
          if (ev.nativeEvent.isComposing) {
            if (ev.key === "Escape") ev.stopPropagation();
            return;
          }
          if (ev.key === "Escape" && open) {
            ev.preventDefault();
            ev.stopPropagation();
            close();
          } else if (ev.key === "Enter") {
            ev.preventDefault();
            if (!open) show();
            else if (active) choose(active);
          } else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
            ev.preventDefault();
            if (!open) return show();
            const delta = ev.key === "ArrowDown" ? 1 : -1;
            if (active)
              setCursor(
                enabled[
                  (enabled.indexOf(active) + delta + enabled.length) %
                    enabled.length
                ].value,
              );
          }
        }}
      />
      {open ? <Search size={15} /> : <ChevronDown size={15} />}
      {open &&
        createPortal(
          <div
            id={id}
            role="listbox"
            ref={menu}
            className="picker-menu"
            aria-label={label ?? t("Варианты", "Options")}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={(ev) => {
              ev.preventDefault();
              ev.stopPropagation();
            }}
          >
            {visible.length === 0 && (
              <div role="status">{t("Ничего не найдено", "No matches")}</div>
            )}
            {visible.map((o, i) => (
              <div
                key={o.value}
                id={id + "-" + i}
                role="option"
                aria-selected={selected === o}
                aria-disabled={o.disabled || undefined}
                data-active={active === o}
                onClick={() => choose(o)}
              >
                <span>
                  {o.label}
                  {o.detail && <small>{o.detail}</small>}
                </span>
                {selected === o && <Check size={15} />}
              </div>
            ))}
          </div>,
          field.current?.closest("dialog") ?? document.body,
        )}
    </span>
  );
}
