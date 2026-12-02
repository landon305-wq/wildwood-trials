# Cache-busting: gives every game module a version query in the import map so browsers always load the newest code after a deploy.
# Run before each commit:  python tools/stamp.py
import os, re, time
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
v = time.strftime('%Y%m%d%H%M%S')
mods = sorted(f for f in os.listdir(os.path.join(root, 'js')) if f.endswith('.js'))
p = os.path.join(root, 'index.html'); s = open(p, encoding='utf8').read()
entries = ''.join(f',\n  "./js/{m}": "./js/{m}?v={v}"' for m in mods)
s = re.sub(r'("three/addons/": "[^"]+")(,\n  "\./js/[^\n]*)*', lambda m: m.group(1) + entries, s, count=1)
s = re.sub(r'<script type="module" src="js/main\.js(\?v=\d+)?"></script>', f'<script type="module" src="js/main.js?v={v}"></script>', s)
open(p, 'w', encoding='utf8').write(s)
print('stamped', v)
