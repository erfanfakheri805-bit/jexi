#!/usr/bin/env bash
# Builds the APK with every optional component, and automatically drops the ones that break the build.
# Components: brain (offline AI), assist (assistant button), wake ("Hey Jexi"), msgs (read/reply to messages),
#             voice (offline Persian voice installer).  Last resort: no offline speech library at all.
# All logs are kept in out/logs.
set -u
mkdir -p out/logs
COMPS="${JEXI_COMPONENTS:-brain assist wake msgs voice}"
NOVOSK=0
BUILT=""
MAX_ATTEMPTS=8

build_try() {
  local comps_csv="$1" novosk="$2"
  rm -rf android
  echo "=== components: ${comps_csv:-none} | no-vosk: $novosk ==="
  npx cap add android || return 11
  python3 scripts/fetch_assets.py || true
  local extra=""
  [ "$novosk" = "1" ] && extra="--no-vosk"
  python3 scripts/patch_android.py --components "$comps_csv" $extra || return 12
  npx cap sync android || return 13
  chmod +x android/gradlew
  ( cd android && ./gradlew assembleRelease --no-daemon --stacktrace ) || return 14
  ls android/app/build/outputs/apk/release/*.apk > /dev/null 2>&1 || return 15
  return 0
}

# the lines of a log that really describe a failure (not the progress chatter)
errlines() {
  local log="$1" out="$2"
  grep -E "error:|^e: |^ERROR|FAILED|What went wrong|Could not|Execution failed|PATCH ERROR|Caused by|Manifest merger|AAPT" "$log" > "$out" 2>/dev/null
  grep -A6 "What went wrong" "$log" >> "$out" 2>/dev/null
  return 0
}

# which optional component does this error text blame?
blame() {
  local log="$1" c="$2" pat=""
  case "$c" in
    brain)  pat="KotlinLlmEngine|litert|LiteRT|kotlin-gradle|JexiBrainPlugin|LlmBridge|LlmEngine|compileReleaseKotlin|kotlin-android" ;;
    assist) pat="JexiSession|JexiInteraction|jexi_interaction|VoiceInteraction|BIND_VOICE" ;;
    wake)   pat="JexiListenService|JexiWakePlugin|foregroundServiceType|FOREGROUND_SERVICE" ;;
    msgs)   pat="JexiMsgPlugin|RemoteInput|JexiNotificationListener" ;;
    voice)  pat="JexiVoicePlugin|REQUEST_INSTALL_PACKAGES|FileProvider" ;;
  esac
  grep -qiE "$pat" "$log"
}

ATTEMPT=0
while [ $ATTEMPT -lt $MAX_ATTEMPTS ]; do
  ATTEMPT=$((ATTEMPT+1))
  CSV=$(echo $COMPS | tr ' ' ',')
  LOG="out/logs/build-$ATTEMPT.log"
  echo "::group::Build attempt $ATTEMPT (components: ${CSV:-none}, no-vosk: $NOVOSK)"
  build_try "$CSV" "$NOVOSK" > "$LOG" 2>&1
  RC=$?
  tail -n 25 "$LOG"
  echo "::endgroup::"
  if [ $RC -eq 0 ]; then
    NAME="${CSV:-core}"; [ "$NOVOSK" = "1" ] && NAME="$NAME-novosk"
    NAME=$(echo "$NAME" | tr ',' '-')
    cp android/app/build/outputs/apk/release/*.apk "out/Jexi-$NAME.apk"
    BUILT="$NAME"
    echo "BUILT variant: $NAME"
    break
  fi
  echo "::warning::Attempt $ATTEMPT failed (code $RC)"
  grep -nE "error:|FAILED|What went wrong|Could not|Execution failed|PATCH ERROR|^e: " "$LOG" | head -n 12
  # decide what to drop (look only at the error lines)
  ERRTXT="out/logs/errors-$ATTEMPT.txt"
  errlines "$LOG" "$ERRTXT"
  {
    echo "#### Attempt $ATTEMPT failed (components: ${CSV:-none}, code $RC)"
    echo '```'
    head -n 40 "$ERRTXT"
    echo '```'
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  DROPPED=""
  NEW=""
  for c in $COMPS; do
    if blame "$ERRTXT" "$c"; then DROPPED="$DROPPED $c"; else NEW="$NEW $c"; fi
  done
  if [ -z "$DROPPED" ]; then
    if [ "$NOVOSK" = "0" ] && grep -qiE "VoskEngine|org\.vosk|alphacephei|jnidispatch|com\.sun\.jna" "$ERRTXT"; then
      NOVOSK=1
      NEW=""
      for c in $COMPS; do [ "$c" != "wake" ] && NEW="$NEW $c"; done
      COMPS=$(echo $NEW)
      echo "::warning::The offline speech library is blamed - rebuilding without it"
      continue
    fi
    CORE_PAT="JexiNativePlugin|MainActivity|JexiAccessibilityService|LaunchFlag"
    case " $COMPS " in *" msgs "*) ;; *) CORE_PAT="$CORE_PAT|JexiNotificationListener";; esac
    if grep -qE "$CORE_PAT" "$ERRTXT"; then
      echo "::error::The error is inside the core code, not in an optional component. Send the log."
      break
    fi
    # nobody is blamed: remove the riskiest remaining component, one at a time
    for c in brain wake msgs voice assist; do
      case " $COMPS " in *" $c "*) DROPPED="$c"; break;; esac
    done
    NEW=""
    for c in $COMPS; do [ "$c" != "$DROPPED" ] && NEW="$NEW $c"; done
  fi
  if [ -z "$DROPPED" ]; then
    if [ "$NOVOSK" = "0" ]; then NOVOSK=1; echo "::warning::Dropping the offline speech library as a last resort"; else break; fi
  else
    echo "::warning::Dropping component(s):$DROPPED"
    COMPS=$(echo $NEW)
  fi
done

if [ -z "$BUILT" ]; then
  echo "::error::No variant could be built. Download the 'build-logs' artifact (or copy the red lines above) and send them."
  exit 1
fi
{
  echo "Variant: $BUILT"
  echo "(brain = offline AI, assist = assistant button, wake = Hey Jexi, msgs = read/reply to messages, voice = offline Persian voice installer)"
} > out/NOTES.txt
{
  echo "### Jexi APK built"
  echo "Variant: **$BUILT**"
  echo "(brain = offline AI, assist = assistant button, wake = Hey Jexi, msgs = read/reply to messages, voice = offline Persian voice installer)"
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit 0
