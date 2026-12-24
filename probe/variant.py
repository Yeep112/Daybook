import subprocess,sys,re
v=sys.argv[1]
def ed(p,f):
    s=open(p,encoding='utf-8').read(); n=f(s); assert n!=s,(p,v); open(p,'w',encoding='utf-8').write(n)
LOOP=re.compile(r'  // 水晶（預設）\n.*?(?=  await page\.click\(\'\.look-opt\[data-v="cute"\]\'\);\n  eq\(label \+ "：可愛風")',re.S)
if v=='nocanvas': ed('docs/app.js',lambda s:s.replace('try { Z.moire(c, seed, w, ht, zoom, size); } catch (e) { return c; }','c.width = c.height = 2;'))
if v=='nogemloop': ed('tests/e2e.js',lambda s:LOOP.sub('',s))
if v=='nocache': ed('docs/app.js',lambda s:s.replace('scenes[key] = c; sceneList.push(key);',''))
if v=='nolayer': ed('docs/style.css',lambda s:s.replace('content: ""; position: fixed; inset: 0; z-index: -2; pointer-events: none; transform: translateZ(0);','content: ""; position: fixed; inset: 0; z-index: -2; pointer-events: none;'))
if v=='oldmore':
    subprocess.run(['git','checkout','52ab92c725d6c17328cd4247d6ffc8e7153717e4','--','docs'],check=True)
    def f(s):
        s=LOOP.sub('''  for (const tone of ["sakura", "mint", "sky", "lavender", "honey", "red"]) {
    await page.click('.chip[data-v="' + tone + '"]');
    await goto(page, base, "#/day");
    await page.waitForSelector(".date-num");
    await overflow(page);
    if (tone === "sky" || tone === "lavender") await shot(page, kind + "-x-" + tone);
    await goto(page, base, "#/settings");
    await page.waitForSelector(".set");
  }
''',s)
        return s.replace('.look-opt[data-v="cute"]','.chip[data-v="cute"]')
    ed('tests/e2e.js',f)
