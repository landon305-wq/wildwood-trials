# Cache-busting: gives every game module a version query in the import map so browsers always load the newest code after a deploy.
# Run before each commit:  python tools/stamp.py   (safe to run any number of times)
import os, re, time, json
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
v = time.strftime('%Y%m%d%H%M%S')
mods = sorted(f for f in os.listdir(os.path.join(root, 'js')) if f.endswith('.js'))
p = os.path.join(root, 'index.html'); s = open(p, encoding='utf8', newline='').read()
m = re.search(r'(<script type="importmap">)(.*?)(</script>)', s, re.S)
body = m.group(2)
# keep the library entries, drop any old ./js entries (even malformed ones), rebuild cleanly
libs = dict(re.findall(r'"(three[^"]*)"\s*:\s*"([^"]+)"', body))
imports = dict(libs); imports.update({f'./js/{f}': f'./js/{f}?v={v}' for f in mods})
nl = '\r\n' if '\r\n' in s else '\n'
block = nl + json.dumps({'imports': imports}, indent=2).replace('\n', nl) + nl
json.loads(block)  # must be valid
s = s[:m.start(2)] + block + s[m.end(2):]
s = re.sub(r'<script type="module" src="js/main\.js(\?v=\d+)?"></script>', f'<script type="module" src="js/main.js?v={v}"></script>', s)
open(p, 'w', encoding='utf8', newline='').write(s)
print('stamped', v)
