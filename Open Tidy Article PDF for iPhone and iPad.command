#!/bin/zsh
set -euo pipefail

script_dir="${0:A:h}"
open -a Xcode "${script_dir}/Tidy Article PDF/Tidy Article PDF.xcodeproj"
