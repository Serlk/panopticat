const issues = new Map<string, [string, string]>([
  [
    "verify_checkout_manually",
    [
      "Проверьте ветку, HEAD и локальные изменения в Git перед продолжением.",
      "Check the Git branch, HEAD and local changes before continuing.",
    ],
  ],
  [
    "dependency",
    [
      "Предыдущая задача не выполнена или её изменения отменены.",
      "A prerequisite failed or was rolled back.",
    ],
  ],
  ["cli", ["Ошибка запуска или выполнения CLI", "CLI invocation failed"]],
  [
    "invalid_reply",
    ["Не удалось разобрать ответ", "Could not parse the reply"],
  ],
  ["uncertain", ["Исход запроса неизвестен", "Request outcome unknown"]],
  [
    "static_scope_mismatch",
    [
      "Снимок не совпадает с перечнем разрешённых файлов.",
      "Snapshot does not match the permitted file list.",
    ],
  ],
  [
    "static_file_unsupported",
    [
      "Нужен текст UTF-8 размером до 128 КиБ на файл.",
      "Expected UTF-8 text up to 128 KiB per file.",
    ],
  ],
  [
    "incomplete_static_read",
    [
      "Нет подтверждения полного чтения файлов и обязательных навыков.",
      "Required files or skills were not fully retrieved.",
    ],
  ],
  [
    "missing_skill",
    [
      "Нет доступного исполнителя со всеми обязательными навыками.",
      "No available provider has every required skill.",
    ],
  ],
  [
    "skill_policy",
    [
      "Проверьте запреты, конфликты навыков и лимит инструкций в профиле проекта.",
      "Check forbidden skills, conflicts and the instruction budget in the project profile.",
    ],
  ],
  [
    "skill_changed",
    [
      "После постановки задачи изменился навык.",
      "Skill changed after scheduling.",
    ],
  ],
  [
    "invalid_proposal",
    [
      "Не удалось проверить формат правок. Изменения не приняты.",
      "Invalid edit proposal. No changes accepted.",
    ],
  ],
  [
    "stale_proposal",
    [
      "Снимок устарел. Правки не приняты.",
      "Stale snapshot. No changes accepted.",
    ],
  ],
  [
    "review_incomplete",
    [
      "Фоновая проверка не завершена. Требуется независимое ревью.",
      "Background review incomplete. Independent review required.",
    ],
  ],
  [
    "snapshot_path_blocked",
    [
      "Указанный путь пересекается с исключённым файлом или ссылкой. Уточните область задачи.",
      "The requested scope overlaps an excluded file or link. Narrow the task scope.",
    ],
  ],
  [
    "snapshot_empty",
    [
      "После фильтрации не осталось доступных файлов.",
      "No files remain after filtering.",
    ],
  ],
  [
    "snapshot_unsupported_link",
    [
      "В снимке есть неподдерживаемая символьная ссылка.",
      "The snapshot contains an unsupported symbolic link.",
    ],
  ],
  [
    "snapshot_submodule",
    [
      "В снимке есть подмодуль Git. Требуется отдельный проект.",
      "A Git submodule requires a separate project.",
    ],
  ],
  [
    "snapshot_sensitive",
    [
      "Фильтр обнаружил возможный секрет. Снимок заблокирован.",
      "A possible secret blocked the snapshot.",
    ],
  ],
  [
    "snapshot_restricted_path",
    ["Обнаружен запрещённый путь в Git.", "Git contains a restricted path."],
  ],
  [
    "snapshot_limit",
    [
      "Размер или число файлов превышает лимит снимка.",
      "The snapshot exceeds its size or file count limit.",
    ],
  ],
  [
    "snapshot_mismatch",
    [
      "Содержимое снимка изменилось после проверки.",
      "Snapshot contents changed after verification.",
    ],
  ],
  [
    "base_changed",
    ["Базовая ревизия изменилась.", "The base revision changed."],
  ],
  [
    "outside_scope",
    [
      "Изменения выходят за разрешённые пути.",
      "Changes exceed the allowed scope.",
    ],
  ],
  [
    "empty_result",
    ["Исполнитель не вернул отчёт.", "The worker returned no report."],
  ],
  [
    "no_changes",
    ["Исполнитель не подготовил изменений.", "The worker made no changes."],
  ],
  ["worker_error", ["Внутренняя ошибка воркера.", "Internal worker error."]],
  [
    "policy_or_empty_result",
    [
      "Запуск остановлен. Точная причина не записана.",
      "Run stopped. No specific cause was recorded.",
    ],
  ],
]);
export function taskIssue(
  reason: string | null,
  t: (ru: string, en: string) => string,
) {
  const label = reason && issues.get(reason);
  return label ? t(...label) : reason;
}
