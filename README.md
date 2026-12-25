# Panopticat

Локальный Agent Control Center. React, TypeScript, Vite, Tailwind, React Flow, ELK и Recharts. Единственный источник данных — служба соседнего проекта panopticat_agents. В интерфейсе нет демонстрационных данных.

Сборка — `npm ci --ignore-scripts`, затем `npm run build`. Проверки — `node check.mjs` и `node --test src/*.test.ts`. Не публикуйте dist в интернете. Статические файлы и API обслуживаются одной локальной службой на http://127.0.0.1:8765.

После установки выберите `panopticat open`. Выполните показанную команду в своём терминале. Для просмотра без управления добавьте --read. Серверные ограничения и восстановление описаны в ../panopticat_agents/INSTALL.md.
