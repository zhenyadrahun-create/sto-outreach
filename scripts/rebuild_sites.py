#!/usr/bin/env python3
"""Переводить усі наявні сторінки клінік у sites/ на тонкі заглушки, які завжди підвантажують актуальний sites/dental-demo.html.
Назву, місто, телефон, адресу й графік беруться зі старої сторінки, тож нічого не втрачається."""
import glob, json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault("CITY", "x")
import find_leads as fl

STR = r'("(?:[^"\\]|\\.)*")'
C_PARSE = re.compile(r'var C=\{name:%s,city:%s,tel:%s,addr:%s,hours:%s\};' % ((STR,) * 5))
done = skipped = 0
for path in sorted(glob.glob("sites/*.html")):
    base = os.path.basename(path)
    if base == "dental-demo.html": continue
    text = open(path, encoding="utf-8").read()
    if "var CONF=" in text: skipped += 1; continue        # вже заглушка
    m = C_PARSE.search(text)
    if not m: print("пропущено (немає даних клініки):", base); continue
    name, city, tel, addr, hours = [json.loads(g.replace("<\\/", "</")) for g in m.groups()]
    open(path, "w", encoding="utf-8").write(fl.stub_page(name, city, tel, addr, hours)); done += 1
msg = "Переведено на актуальний шаблон: %d сторінок. Уже були заглушками: %d." % (done, skipped)
print(msg)
if os.environ.get("GITHUB_STEP_SUMMARY"): open(os.environ["GITHUB_STEP_SUMMARY"], "a").write(msg + "\n")
