import type { T } from "./api";

export function strataStatus(reason: string, t: T) {
  switch (reason) {
    case "AVAILABLE":
    case "CONFIGURED":
      return t("Готова к работе", "Ready");
    case "BUSY":
    case "node_busy":
      return t("Занята · ждём свободный слот", "Busy · waiting for a slot");
    case "ACCESS_DENIED":
      return t("Нет допуска к проекту", "No project access");
    case "TASK_UNSUITABLE":
    case "CAPABILITY_UNSUPPORTED":
      return t("Задача не подходит для Strata", "Task not suitable for Strata");
    case "PROJECT_POLICY":
      return t("Ограничение маршрутизации", "Routing policy restriction");
    case "TRIAL_PENDING":
      return t(
        "Пробное задание пока без независимой оценки",
        "Trial awaiting independent evidence",
      );
    case "QUALITY_HOLD":
      return t(
        "AUTO приостановлен по результатам прошлых задач",
        "AUTO on hold due to earlier results",
      );
    case "TRIAL":
      return t(
        "Пробное назначение · без повышения приоритета",
        "Trial assignment · no priority boost",
      );
    case "QUALIFIED":
      return t(
        "Выбрана по результатам прошлых задач",
        "Selected based on prior results",
      );
    case "PAUSED":
      return t("Выдача приостановлена", "Dispatch paused");
    case "DISABLED":
      return t("Отключена", "Disabled");
    case "STEAM":
    case "GAMING":
      return t("Игровой режим", "Gaming mode");
    case "ON_DEMAND":
      return t("Готова к загрузке по запросу", "Ready to load on demand");
    case "AUTO_SLEEP":
    case "STANDBY":
      return t("Модель выгружена", "Model unloaded");
    case "VERIFYING":
      return t(
        "Ждём подтверждения, что узел завершил прошлый запрос",
        "Waiting for the node to confirm the previous request has stopped",
      );
    case "AUTH_REQUIRED":
      return t("Нужна авторизация", "Sign-in required");
    case "MODE_UNKNOWN":
    case "UNKNOWN":
      return t("Нет свежих данных", "No fresh status");
    default:
      return t("Недоступна", "Unavailable") + " · " + reason;
  }
}
