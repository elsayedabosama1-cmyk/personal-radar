#!/usr/bin/env bash
# اختبار تشغيل كامل على النسخة المنشورة. يتطلب /tmp/pr-app-pass.txt
set -u
BASE="https://personal-radar-api.elsayedabosama1.workers.dev"
PASS_FILE="${PASS_FILE:-/tmp/pr-app-pass.txt}"
COOKIE=/tmp/pr-cookie.txt
rm -f "$COOKIE"

echo "== 1) health =="
curl -s -o /tmp/v-health.json -w "http=%{http_code}\n" --max-time 20 "$BASE/api/health"
cat /tmp/v-health.json; echo

echo "== 2) login =="
PASS="$(cat "$PASS_FILE")"
curl -s -c "$COOKIE" -o /tmp/v-login.json -w "http=%{http_code}\n" --max-time 20 \
  -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  --data-binary "$(printf '{"password":"%s"}' "$PASS")"
cat /tmp/v-login.json; echo

echo "== 3) session check =="
curl -s -b "$COOKIE" --max-time 20 "$BASE/api/auth/me"; echo

echo "== 4) ingest run =="
curl -s -b "$COOKIE" -o /tmp/v-ingest.json -w "http=%{http_code}\n" --max-time 120 \
  -X POST "$BASE/api/ingest/run" -H 'Content-Type: application/json' -d '{"force":true}'
python3 - <<'PY'
import json
try:
    d = json.load(open('/tmp/v-ingest.json'))
    print({k: d.get(k) for k in ('sourcesRun','sourcesFailed','itemsFound','itemsNew','topicsCreated','topicsUpdated','alertsCreated')})
    for row in d.get('perSource', []):
        print(f"  {row['key']}: {row['status']} found={row['found']} new={row['added']} {row.get('error') or ''}")
except Exception as exc:
    print('ingest parse error', exc, open('/tmp/v-ingest.json').read()[:300])
PY

echo "== 5) overview =="
curl -s -b "$COOKIE" --max-time 30 "$BASE/api/overview" -o /tmp/v-overview.json
python3 - <<'PY'
import json
d = json.load(open('/tmp/v-overview.json'))
print('counts:', json.dumps(d.get('counts'), ensure_ascii=False))
print('top:', [t['title'][:45] for t in d.get('top_topics', [])[:3]])
PY

echo "== 6) topics sample =="
curl -s -b "$COOKIE" --max-time 30 "$BASE/api/topics?limit=3" -o /tmp/v-topics.json
python3 - <<'PY'
import json
d = json.load(open('/tmp/v-topics.json'))
print('total:', d.get('total'))
for t in d.get('topics', [])[:3]:
    print(' -', t['title'][:60], '| score', t['trend_score'], '| items', t['item_count'])
PY

echo "== 7) cron evidence (recent runs) =="
curl -s -b "$COOKIE" --max-time 30 "$BASE/api/sources" -o /tmp/v-sources.json
python3 - <<'PY'
import json
d = json.load(open('/tmp/v-sources.json'))
runs = d.get('recent_runs', [])
print('runs:', len(runs))
for r in runs[:6]:
    print(' ', r.get('started_at'), 'src', r.get('source_id'), r.get('status'), 'new', r.get('items_new'))
ok = [s for s in d.get('sources', []) if s.get('last_success_at')]
print('sources with success:', len(ok), 'of', len(d.get('sources', [])))
PY
