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

OLD='52ab92c725d6c17328cd4247d6ffc8e7153717e4'
if v=='newcss':
    subprocess.run(['cp','docs/style.css','/tmp/new.css'],check=True); subprocess.run(['git','checkout',OLD,'--','docs'],check=True); subprocess.run(['cp','/tmp/new.css','docs/style.css'],check=True)
    ed('tests/e2e.js',lambda s:LOOP.sub('',s).replace('.look-opt[data-v="cute"]','.chip[data-v="cute"]'))
if v=='oldcss':
    subprocess.run(['git','checkout',OLD,'--','docs/style.css'],check=True); ed('tests/e2e.js',lambda s:LOOP.sub('',s))
if v=='nav5': ed('docs/index.html',lambda s:re.sub(r'    <a href="#/samples".*?</a>\n','',s))
if v=='noveil': ed('docs/app.js',lambda s:re.sub(r'    doc\.documentElement\.style\.setProperty\("--veil".*?\n','',s).replace('else el.style.removeProperty(k);',''))

if v.startswith('fix'): subprocess.run(['cp','probe/app.fix.js','docs/app.js'],check=True)
subprocess.run(['cp','probe/e2e.fix.js','tests/e2e.js'],check=True)
