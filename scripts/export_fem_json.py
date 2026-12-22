"""
Выгружает итоговые цифры ФЭМ проекта из Excel-модели в JSON для раздела «Финмодель».

Запуск (из корня репозитория):
    python scripts/export_fem_json.py "путь/к/модели.xlsx" --project "БЦ KIS" --title "БЦ KIS — продажа по новым ТЭП"

--project  название проекта точно как в приложении (по нему блок находит свою ФЭМ);
--title    заголовок блока (по умолчанию — название проекта);
--scenario подпись сценария (по умолчанию «Базовый сценарий»);
--out      папка с JSON (по умолчанию frontend/public/data/fem);
--cut-after-sale  корпоративная модель: не учитывать годы после продажи (например, расходы
           на эксплуатацию уже проданного здания); NPV и IRR пересчитываются по ставке модели.

Скрипт пишет <папка>/<проект латиницей>.json и добавляет проект в <папка>/index.json.
Понимает два формата модели (определяет сам):
- шаблон «ФЭМ one-page шаблон BI Property» — именованные ячейки KPI_…, SU_…, CF_…, поток по кварталам;
- корпоративная модель — листы БДР и БДДС (тыс. ₸, по годам): выручка и чистая прибыль из БДР,
  поступления, использование и поток из БДДС, IRR/NPV из блока «Эффективность проекта».
Перед запуском откройте модель в Excel и сохраните её: скрипт читает значения, которые
Excel записывает в файл при сохранении. Нужен openpyxl (pip install openpyxl).
"""
import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook

DEFAULT_OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "data" / "fem"

TRANSLIT = dict(zip(
    "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
    ["a", "b", "v", "g", "d", "e", "e", "zh", "z", "i", "y", "k", "l", "m", "n", "o", "p", "r", "s", "t",
     "u", "f", "h", "ts", "ch", "sh", "sch", "", "y", "", "e", "yu", "ya"],
))


def slug(name):
    """«БЦ KIS» → «bts-kis»: имя файла латиницей."""
    s = "".join(TRANSLIT.get(c, c) for c in name.lower())
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "project"


def cells(wb, name):
    """Значения всех ячеек именованного диапазона (одна ячейка или строка)."""
    if name not in wb.defined_names:
        sys.exit(f"В модели нет именованной ячейки {name}. Модель должна быть по шаблону «ФЭМ one-page».")
    dn = wb.defined_names[name]
    out = []
    for sheet, ref in dn.destinations:
        rng = wb[sheet][ref.replace("$", "")]
        if not isinstance(rng, tuple):
            return [rng.value]
        for row in rng:
            for c in (row if isinstance(row, tuple) else (row,)):
                out.append(c.value)
    return out


def one(wb, name):
    v = cells(wb, name)[0]
    if v is None:
        sys.exit(f"Ячейка {name} пустая. Откройте модель в Excel, сохраните и запустите снова.")
    return v


def num(wb, name):
    v = one(wb, name)
    return round(float(v), 4) if isinstance(v, (int, float)) else None


def build(wb, title, scenario):
    s = lambda n: num(wb, n) or 0.0

    sources = [
        {"label": "Продажи в проект", "value": s("SU_Presales"), "color": "#1D9E75"},
        {"label": "Собственный капитал", "value": s("SU_Equity"), "color": "#534AB7"},
        {"label": "Докапитализация", "value": s("SU_CashCall"), "color": "#D85A30"},
        {"label": "Кредит", "value": s("SU_Debt"), "color": "#378ADD"},
    ]
    uses = [
        {"label": "СМР", "value": s("SU_Use_Construction") + s("SU_Use_Contingency")},
        {"label": "КПН + НДС", "value": s("SU_Use_CIT") + s("SU_Use_VAT")},
        {"label": "Земля", "value": s("SU_Use_Land")},
        {"label": "ПИР + реализация", "value": s("SU_Use_Design") + s("SU_Use_Selling")},
        {"label": "Проценты по кредиту", "value": s("SU_Use_Interest")},
        {"label": "OPEX", "value": s("SU_Use_Opex")},
    ]
    uses = [u for u in uses if abs(u["value"]) > 0.05]
    uses.sort(key=lambda u: -u["value"])

    labels = cells(wb, "CF_Labels")
    cf = [round(float(v or 0), 2) for v in cells(wb, "CF_Project")]
    # хвост из нулевых кварталов не показываем, оставляем один пустой квартал после последнего движения
    last = max((i for i, v in enumerate(cf) if abs(v) > 0.05), default=len(cf) - 1)
    cut = min(len(cf), last + 2)

    data = {
        "title": title,
        "scenario": scenario,
        "updated": datetime.now().strftime("%d.%m.%Y %H:%M"),
        "gba": num(wb, "INP_GBA"),
        "gla": num(wb, "INP_GLA"),
        "checks_ok": one(wb, "KPI_Status") == "OK",
        "kpi": {
            "revenue": num(wb, "KPI_Revenue_VAT"),
            "net_profit": num(wb, "KPI_Net_Profit"),
            "ros": num(wb, "KPI_ROS"),
            "irr": num(wb, "KPI_IRR_Project"),
            "npv": num(wb, "KPI_NPV_Project"),
            "wacc": None,
        },
        "sources": {"total": s("SU_Sources_Total"), "items": sources},
        "uses": {"total": s("SU_Uses_Total"), "items": uses},
        "cashflow": {"labels": [str(x) for x in labels[:cut]], "values": cf[:cut]},
    }
    # ставка дисконтирования для подписи плитки NPV
    if "INP_WACC" in wb.defined_names:
        data["kpi"]["wacc"] = num(wb, "INP_WACC")
    return data


# --- корпоративная модель (листы БДР / БДДС) ------------------------------------------

SECTIONS = ("Операционная деятельность", "Инвестиционная деятельность", "Финансовая деятельность")
EQUITY, DEBT = r"вклад|капитал|собствен", r"кредит|заем|займ"


def label(row):
    v = row[0]
    return v.strip() if isinstance(v, str) else ""


def sheet_rows(ws, max_row=150):
    return [list(r) for r in ws.iter_rows(max_row=max_row, max_col=60, values_only=True)]


def first_num(row):
    return next((v for v in row[1:] if isinstance(v, (int, float))), None)


def corp_flows(rows, cols):
    """БДДС → {раздел: {"in"|"out": [(статья, [по годам])], "in_total"|"out_total": [по годам]}}."""
    year_vals = lambda r: [r[c] if isinstance(r[c], (int, float)) else 0.0 for c in cols]
    empty = lambda: {"in": [], "out": [], "in_total": [0.0] * len(cols), "out_total": [0.0] * len(cols)}
    flows, sec, part = {s: empty() for s in SECTIONS}, None, None
    for r in rows:
        lab = label(r)
        if lab in SECTIONS:
            sec, part = lab, None
        elif lab.startswith("Изменение денег"):
            sec = None
        elif sec and lab in ("Поступление", "Выбытие"):
            part = "in" if lab == "Поступление" else "out"
            flows[sec][part + "_total"] = year_vals(r)
        elif sec and part and lab:
            flows[sec][part].append((lab, year_vals(r)))
    return flows


def efficiency(rows, cols):
    """NPV, IRR, ставка и NCF по годам: блок «Эффективность проекта», а если его нет — первый блок «Эффективность …»."""
    blocks = [i for i, r in enumerate(rows) if label(r).lower().startswith("эффективность")]
    if not blocks:
        return {"npv": None, "irr": None, "wacc": None, "of": None, "ncf": None}
    start = next((i for i in blocks if label(rows[i]).lower() == "эффективность проекта"), blocks[0])
    title = label(rows[start]).lower()
    out = {"npv": None, "irr": None, "wacc": None, "ncf": None,
           "of": "проекта" if title.endswith("проекта") else "собственного капитала"}
    for r in rows[start + 1:start + 16]:
        lab, v = label(r).upper(), first_num(r)
        if lab.startswith("ЭФФЕКТИВНОСТЬ"):
            break
        if lab.startswith("NCF") and out["ncf"] is None:
            out["ncf"] = [r[c] if isinstance(r[c], (int, float)) else 0.0 for c in cols]
        for key in ("NPV", "IRR", "WACC"):
            if lab == key and out[key.lower()] is None and isinstance(v, (int, float)):
                out[key.lower()] = v
    return out


def npv(rate, flows):
    """Как в моделях: первый период не дисконтируется."""
    return sum(v / (1 + rate) ** t for t, v in enumerate(flows))


def irr(flows):
    """IRR делением отрезка; None, если поток не меняет знак или корня нет в [-99%, 1000%]."""
    if not (any(v < 0 for v in flows) and any(v > 0 for v in flows)):
        return None
    lo, hi = -0.99, 10.0
    if npv(lo, flows) * npv(hi, flows) > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        if npv(lo, flows) * npv(mid, flows) <= 0:
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2


def pl_sheet(wb):
    """Лист БДР модели: тот из «БДР…», где есть строка «Чистая прибыль»."""
    for name in [n for n in wb.sheetnames if n.startswith("БДР")]:
        rows = sheet_rows(wb[name], 60)
        if any(label(r) == "Чистая прибыль" for r in rows):
            return rows
    return []


def build_corp(wb, title, scenario, cut_after_sale=False):
    """cut_after_sale: не учитывать годы после последнего года продажи (например, ошибочные
    операционные расходы проданного здания) — чистая прибыль, поток, NPV и IRR пересчитываются."""
    k = 1000  # модели в тыс. ₸ → млн ₸
    bdds, bdr = sheet_rows(wb["БДДС"]), pl_sheet(wb)
    # строка 2 — годы, данные — колонки с годом
    cols = [i for i, v in enumerate(bdds[1]) if isinstance(v, int) and 1990 < v < 2100]
    years = [bdds[1][c] for c in cols]
    n = len(cols)
    f = corp_flows(bdds, cols)
    op, inv, fin = (f[s] for s in SECTIONS)
    tot = lambda xs, idx=range(n): sum(xs[i] for i in idx)
    pick = lambda items, pat: [sum(v[i] for lab, v in items if re.search(pat, lab, re.I)) for i in range(n)]

    # горизонт: все годы модели или (cut_after_sale) по последний год с поступлениями от продажи
    horizon = n
    if cut_after_sale:
        sales = pick(op["in"], r"продаж")
        sold = [i for i in range(n) if sales[i] > 0.5]
        if not sold:
            sys.exit("--cut-after-sale: в БДДС нет поступлений от продажи.")
        horizon = sold[-1] + 1
    H = range(horizon)

    def bdr_total(name):
        r = next((r for r in bdr if label(r) == name), None)
        if not r:
            return None
        if cut_after_sale:  # колонки БДР совпадают с колонками БДДС
            return sum(r[c] for c in cols[:horizon] if isinstance(r[c], (int, float)))
        return sum(v for v in r[1:] if isinstance(v, (int, float)))

    net_profit, revenue = bdr_total("Чистая прибыль"), bdr_total("Выручка")

    # период девелопмента — годы с инвестиционными затратами; источники и использование — за него
    dev = [i for i in range(n) if inv["out_total"][i] > 0.5] or list(range(n))
    uses = [{"label": lab, "value": tot(v) / k} for lab, v in inv["out"] if abs(tot(v)) > 50]
    taxes, interest = tot(pick(op["out"], r"^(НДС|КПН)"), dev), tot(pick(op["out"], r"процент"), dev)
    if taxes > 50:
        uses.append({"label": "КПН + НДС", "value": taxes / k})
    if interest > 50:
        uses.append({"label": "Проценты по кредиту", "value": interest / k})
    uses.sort(key=lambda u: -u["value"])
    uses_total = sum(u["value"] for u in uses)

    inflows = inv["in"] + fin["in"]
    equity = tot(pick(inflows, EQUITY), dev) / k
    debt = tot(pick(inflows, DEBT), dev) / k
    other = sum(tot(v, dev) for lab, v in inflows if not re.search(EQUITY + "|" + DEBT, lab, re.I)) / k
    own = max(0.0, uses_total - equity - debt - other)  # остальное покрывают продажи/аренда проекта
    sources = [
        {"label": "Продажи и аренда в проект", "value": own, "color": "#1D9E75"},
        {"label": "Собственный капитал", "value": equity, "color": "#534AB7"},
        {"label": "Прочее финансирование", "value": other, "color": "#D85A30"},
        {"label": "Кредит", "value": debt, "color": "#378ADD"},
    ]
    sources = [s for s in sources if s["value"] > 0.05 or s["label"] in ("Собственный капитал", "Кредит")]

    # поток проекта по годам: операционная деятельность минус инвестиционные затраты
    # (вклады инвестора в инвестиционном разделе — финансирование, не поток проекта)
    op_net = [op["in_total"][i] - op["out_total"][i] for i in range(n)]
    cf = [round((op_net[i] - inv["out_total"][i]) / k, 2) for i in H]
    # для графика: приток (поступления от операций) и отток (операционные выплаты + инвестиции)
    inflow = [round(op["in_total"][i] / k, 2) for i in H]
    outflow = [round(-(op["out_total"][i] + inv["out_total"][i]) / k, 2) for i in H]
    # разбивка по статьям за каждый год: поступления (+) и расходы (−); НДС и КПН вместе
    def items(rows, i, sign, capex=False):
        out = {}
        for lab, v in rows:
            name = "КПН + НДС" if re.match(r"^(НДС|КПН)\b", lab) else re.sub(r"\s*%$", "", lab)
            out[name] = out.get(name, 0.0) + v[i]
        return [{"label": n, "value": round(sign * v / k, 2), **({"capex": True} if capex else {})}
                for n, v in out.items() if abs(v) > 0.5]
    # capex: статья инвестиционных затрат (график показывает такие годы по статьям)
    breakdown = [{"in": items(op["in"], i, 1), "out": items(op["out"], i, -1) + items(inv["out"], i, -1, True)} for i in H]
    # если статьи не сходятся с итоговыми строками модели — показываем разницу отдельным шагом
    for i, b in zip(H, breakdown):
        diff = round(cf[i] - sum(x["value"] for x in b["in"] + b["out"]), 2)
        if abs(diff) > 0.1:
            b["in" if diff > 0 else "out"].append({"label": "Расхождение с итогом модели", "value": diff})
    nz = [i for i, v in enumerate(cf) if abs(v) > 0.05]
    lo, hi = (nz[0], min(horizon, nz[-1] + 2)) if nz else (0, horizon)

    eff = efficiency(bdds, cols)
    if cut_after_sale and eff["ncf"] and eff["wacc"] is not None:
        flows = eff["ncf"][:horizon]
        eff["npv"], eff["irr"] = npv(eff["wacc"], flows), irr(flows)

    inp = sheet_rows(wb["Input"], 40) if "Input" in wb.sheetnames else []
    text = lambda r: " ".join(str(v) for v in r[:3] if isinstance(v, str))  # подпись в колонке A или B
    area = lambda pat: next((first_num(r) for r in inp if re.search(pat, text(r).strip(), re.I)), None)
    r4 = lambda x: None if x is None else round(float(x), 4)
    return {
        "title": title,
        "scenario": scenario + (f" · без расходов после продажи ({years[horizon - 1]})" if cut_after_sale else ""),
        "updated": datetime.now().strftime("%d.%m.%Y %H:%M"),
        "gba": r4(area(r"(^|\s)Общая площадь")),
        "gla": r4(area(r"GLA")),
        "checks_ok": None,  # в корпоративной модели нет листа проверок
        "kpi": {
            "revenue": r4(tot(op["in_total"], H) / k),
            "revenue_label": "Поступления от продаж и аренды",
            "net_profit": r4(net_profit / k) if net_profit is not None else None,
            "ros": r4(net_profit / revenue) if net_profit is not None and revenue else None,
            "irr": r4(eff["irr"]),
            "irr_label": f"IRR {eff['of']}" if eff["of"] else None,
            "npv": r4(eff["npv"] / k) if eff["npv"] is not None else None,
            "wacc": r4(eff["wacc"]),
        },
        "sources": {"total": round(sum(s["value"] for s in sources), 4),
                    "items": [{**s, "value": round(s["value"], 4)} for s in sources]},
        "uses": {"total": round(uses_total, 4), "items": [{**u, "value": round(u["value"], 4)} for u in uses]},
        "cashflow": {"period": "year", "labels": [str(y) for y in years[lo:hi]], "values": cf[lo:hi],
                     "inflows": inflow[lo:hi], "outflows": outflow[lo:hi], "breakdown": breakdown[lo:hi]},
    }


def write_json(path, data):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def main():
    # русские сообщения не должны падать в консоли Windows с кодировкой cp1252/cp866
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Выгрузка ФЭМ проекта в JSON для дашборда.")
    ap.add_argument("xlsx", help="Excel-модель ФЭМ (сохранённая в Excel)")
    ap.add_argument("--project", required=True, help="название проекта точно как в приложении")
    ap.add_argument("--title", help="заголовок блока (по умолчанию — название проекта)")
    ap.add_argument("--scenario", default="Базовый сценарий", help="подпись сценария")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="папка с JSON")
    ap.add_argument("--cut-after-sale", action="store_true",
                    help="корп. модель: не учитывать годы после продажи (расходы проданного здания)")
    a = ap.parse_args()

    title = a.title or a.project
    wb = load_workbook(a.xlsx, data_only=True, read_only=True)
    if "KPI_Revenue_VAT" in wb.defined_names:
        wb.close()
        data = build(load_workbook(a.xlsx, data_only=True), title, a.scenario)
    elif {"БДР", "БДДС"} <= set(wb.sheetnames):
        data = build_corp(wb, title, a.scenario, a.cut_after_sale)
    else:
        sys.exit("Модель не узнана: нужен шаблон «ФЭМ one-page» (ячейки KPI_…) или листы БДР и БДДС.")

    a.out.mkdir(parents=True, exist_ok=True)
    index_path = a.out / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    file = index.get(a.project) or f"{slug(a.project)}.json"
    write_json(a.out / file, data)
    index[a.project] = file
    write_json(index_path, dict(sorted(index.items())))
    print(f"Готово: {a.out / file} (проект «{a.project}» в {index_path.name})")


if __name__ == "__main__":
    main()
