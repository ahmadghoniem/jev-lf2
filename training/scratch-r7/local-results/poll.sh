for i in $(seq 1 60); do
  out=$(ego-browser nodejs <<'EOF'
const task = await taskSpace(9);
const page = task.page("p1");
const t = await page.evaluate(() => [...document.querySelectorAll('.xterm-rows')].map(e => e.innerText).join("\n"));
const m = t.match(/JOB_GONE_\d+[\s\S]*/);
console.log(m ? "FOUND\n" + m[0] : "WAIT");
EOF
)
  echo "$(date -u +%H:%M:%S) $(echo "$out" | head -1)"
  if echo "$out" | grep -q FOUND; then echo "$out"; exit 0; fi
  sleep 60
done
echo TIMEOUT
