#!/bin/sh
# GitHub가 만든 서명 안 된 앱을 서명해서 public/에 넣는다. 사용법: ./sign.sh app-release-unsigned.apk debug.keystore
set -e
D=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
zipalign -f 4 "$1" "$T/a.apk"
apksigner sign --ks "$2" --ks-pass pass:android --v4-signing-enabled false --out "$D/../public/photo-diary.apk" "$T/a.apk"
apksigner verify --print-certs "$D/../public/photo-diary.apk"
