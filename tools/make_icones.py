"""Gera src/ui/icones.json: qual é o ícone (só o NOME) e a qualidade de cada item do WoW Forever.
A figura em si não vai no app: a tela busca no site da Blizzard (render.worldofwarcraft.com).
Os ícones novos do Forever que o site da Blizzard ainda não tem vêm do site do Wowhead (wow.zamimg.com).

Uso: python tools/make_icones.py [build]   (build do WoW Forever = produto "wowf" em https://wago.tools/api/builds)
Formato: {"nomes": [...], "wowhead": posição do primeiro nome que vem do Wowhead,
          "itens": {"<item>": posição_do_nome * 10 + qualidade (9 = não se sabe)}}
"""
import csv, io, json, os, sys, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
UA = {"User-Agent": "Mozilla/5.0"}
CDN = "https://render.worldofwarcraft.com/us/icons/56/%s.jpg"
WOWHEAD = "https://wow.zamimg.com/images/wow/icons/large/%s.jpg"


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()


build = sys.argv[1] if len(sys.argv) > 1 else json.loads(fetch("https://wago.tools/api/builds"))["wowf"][0]["version"]


def table(name):
    return csv.DictReader(io.StringIO(fetch(f"https://wago.tools/db2/{name}/csv?build={build}").decode("utf-8")))


files = {r["ID"]: r["FileName"].rsplit(".", 1)[0].strip().lower().replace(" ", "-")
         for r in table("ManifestInterfaceData") if r["FilePath"].lower().rstrip("\\") == "interface\\icons"}
look = {r["ID"]: r["DefaultIconFileDataID"] for r in table("ItemAppearance")}
via = {}
for r in table("ItemModifiedAppearance"):
    via.setdefault(r["ItemID"], look.get(r["ItemAppearanceID"], "0"))
quality = {r["ID"]: int(r["OverallQualityID"]) for r in table("ItemSparse")}

icon, sem = {}, 0
for r in table("Item"):
    f = r["IconFileDataID"] if r["IconFileDataID"] != "0" else via.get(r["ID"], "0")
    if f in files:
        icon[int(r["ID"])] = files[f]
    else:
        sem += 1


def ok(name, site=CDN):
    for _ in range(3):
        try:
            urllib.request.urlopen(urllib.request.Request(site % name, headers=UA, method="HEAD"), timeout=30)
            return name, True
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return name, False
        except Exception:
            pass
    return name, None


with ThreadPoolExecutor(32) as ex:
    res = dict(ex.map(ok, sorted(set(icon.values()))))
if any(v is None for v in res.values()):
    sys.exit("A rede falhou em alguns ícones: rode de novo.")
with ThreadPoolExecutor(16) as ex:
    res2 = dict(ex.map(lambda n: ok(n, WOWHEAD), [n for n, v in res.items() if not v]))
names = [n for n, v in res.items() if v]
wowhead = len(names)
names += [n for n, v in res2.items() if v]
pos = {n: i for i, n in enumerate(names)}
itens = {str(i): pos[n] * 10 + min(quality.get(str(i), 9), 9) for i, n in sorted(icon.items()) if n in pos}
json.dump({"build": build, "nomes": names, "wowhead": wowhead, "itens": itens},
          open(os.path.join(ROOT, "src", "ui", "icones.json"), "w", encoding="utf-8", newline="\n"), separators=(",", ":"))

book = json.load(open(os.path.join(ROOT, "src", "data", "receitas.json"), encoding="utf-8"))
need = set()
for p in book["Professions"]:
    for r in p["Recipes"]:
        need.add(r.get("Item")); need.update(m["Id"] for m in r["Reagents"])
need.discard(None); need.discard(0)
falta = [i for i in need if str(i) not in itens]
print(f"build {build}: {len(itens)} itens, {len(names)} ícones ({len(names) - wowhead} do Wowhead), {sem} sem ícone")
print("sem figura em nenhum site:", sorted(n for n, v in res2.items() if not v))
print(f"receitas: {len(need) - len(falta)} de {len(need)} com ícone; faltam {[(i, icon.get(i)) for i in falta][:30]}")
