#!/bin/sh
# Склеивает стили в styles/bundle.css (порядок важен: он такой же, как раньше шёл в index.html).
# Запускать после любой правки файлов в styles/. index.html подключает только bundle.css.
cd "$(dirname "$0")" || exit 1
: > styles/bundle.css
for f in styles/base.css styles/header.css styles/status.css styles/schedule.css styles/settings.css styles/responsive.css styles/theme.css styles/settings-page.css styles/graphite.css styles/glass.css styles/background.css styles/bottom-nav.css styles/theme-cards.css styles/mock.css styles/schedule-editor.css styles/motion.css styles/extras.css; do
  cat "$f" >> styles/bundle.css
  printf '\n' >> styles/bundle.css
done
echo "styles/bundle.css: $(wc -c < styles/bundle.css) байт"
