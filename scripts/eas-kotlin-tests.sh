#!/usr/bin/env bash
# EAS runs this after an Android build succeeds (package.json "eas-build-on-success"). It runs the
# Kotlin unit tests of bapp's own modules (modules/*/android/src/test), reusing the release build's
# compiled classes. A failing test fails the build, so no APK ships with one. Local Macs here have no
# JDK or Android SDK, so EAS is where these tests run.
set -euo pipefail
if [ "${EAS_BUILD_PLATFORM:-}" != "android" ]; then
  exit 0
fi
cd "$(dirname "$0")/../android"
./gradlew --console=plain :background-jobs:testReleaseUnitTest :sms-inbox:testReleaseUnitTest
