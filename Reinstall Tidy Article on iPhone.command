#!/bin/zsh
set -euo pipefail

# Which device: the name Xcode shows for it. Taken from the first argument,
# then TIDY_ARTICLE_DEVICE, then the first line of a ".device-name" file beside
# this script (git-ignored, so double-clicking works without editing anything).
project_root="${0:A:h}"
device_name="${1:-${TIDY_ARTICLE_DEVICE:-}}"
if [[ -z "$device_name" && -r "${project_root}/.device-name" ]]; then
  device_name="$(head -n 1 "${project_root}/.device-name")"
fi
if [[ -z "$device_name" ]]; then
  print -u2 "Usage: ${0:t} \"<device name as shown in Xcode>\""
  print -u2 "Or put the name in ${project_root}/.device-name. Devices this Mac knows about:"
  xcrun devicectl list devices >&2 || true
  exit 64
fi
work_dir="$(mktemp -d "${TMPDIR:-/tmp}/tidy-article-install.XXXXXX")"
trap 'rm -rf -- "$work_dir"' EXIT

print "Keep ${device_name} unlocked and connected to this Mac."
print "Building Tidy Article and checking its signing profiles…"
if ! xcodebuild \
  -project "${project_root}/Tidy Article PDF/Tidy Article PDF.xcodeproj" \
  -scheme "Tidy Article PDF" -configuration Debug \
  -destination "platform=iOS,name=${device_name}" \
  -derivedDataPath "${work_dir}/DerivedData" \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
  build > "${work_dir}/build.log" 2>&1; then
  tail -n 60 "${work_dir}/build.log"
  exit 1
fi

app_path="${work_dir}/DerivedData/Build/Products/Debug-iphoneos/Tidy Article PDF.app"
codesign --verify --deep --strict "$app_path"
python3 - "$app_path" <<'PY'
import datetime
import pathlib
import plistlib
import subprocess
import sys

app = pathlib.Path(sys.argv[1])
for bundle in (app, app / "PlugIns/Tidy Article PDF Extension.appex"):
    data = subprocess.check_output(
        ["security", "cms", "-D", "-i", str(bundle / "embedded.mobileprovision")],
        stderr=subprocess.DEVNULL,
    )
    profile = plistlib.loads(data)
    expiry = profile["ExpirationDate"].replace(tzinfo=datetime.timezone.utc)
    if expiry <= datetime.datetime.now(datetime.timezone.utc):
        raise SystemExit(f"{bundle.name}: signing profile is still expired. Open Xcode and check Signing & Capabilities.")
    print(f"{bundle.name}: expires {expiry.astimezone():%B %d, %Y at %I:%M %p %Z}")
    if profile.get("LocalProvision"):
        print("Apple Personal Team signing lasts at most seven days. This installation needs periodic renewal.")
PY

xcrun devicectl device install app --device "$device_name" "$app_path" --timeout 60
if ! xcrun devicectl device process launch --device "$device_name" \
  com.brianfinrow.tidyarticlepdf --timeout 30; then
  print "If iOS requests developer trust, open Settings → General → VPN & Device Management and trust your Apple Account."
  print "Then open Tidy Article PDF on the device. The app update is already installed."
  exit 1
fi
print "Tidy Article opened. In Safari, invoke it on an article to check the PDF preview."
