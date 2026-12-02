#!/bin/zsh
set -euo pipefail

script_dir="${0:A:h}"
project_dir="${script_dir}/../../build/safari"

if xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
  packager="safari-web-extension-packager"
elif xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  packager="safari-web-extension-converter"
else
  print -u2 "Safari packaging needs the current full version of Xcode (Command Line Tools alone are not enough)."
  print -u2 "Install Xcode from the Mac App Store, open it once, then run this script again."
  exit 1
fi

xcrun "${packager}" "${script_dir}" \
  --project-location "${project_dir}" \
  --app-name "Tidy Article PDF" \
  --bundle-identifier "com.brianfinrow.tidyarticlepdf" \
  --macos-only \
  --swift \
  --no-open

print "Safari project created at: ${project_dir}"
print "Open it in Xcode, choose your signing team, and press Run once."
