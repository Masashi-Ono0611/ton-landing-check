"""Makes yaml/dc/lulea.json: hour by hour, the meters and servers of the small data centre of the WEDISTRICT project in Lulea.
Data: "Operational data from the Lulea demosite in WEDISTRICT", Zenodo record 14163174, CC BY 4.0. Run it before a deployment:
uv run --no-project --with openpyxl python3 -I scripts/lulea.py <folder with ServerData.xlsx and MeterData.xlsx>"""
import datetime as dt
import json
import pathlib
import sys

import openpyxl

START = dt.datetime(2023, 1, 11)
folder, out = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).resolve().parent.parent / 'yaml' / 'dc'


def rows(book, sheet):
    yield from list(book[sheet].iter_rows(values_only=True))[1:]


def series(pairs, digits):
    got = {}
    for at, value in pairs:
        if isinstance(at, dt.datetime) and isinstance(value, (int, float)):
            hour = round((at - START).total_seconds() / 3600)
            if hour >= 0:
                got.setdefault(hour, round(value, digits))
    first, last = min(got), max(got)
    return {'first': first, 'v': [got.get(h) for h in range(first, last + 1)]}


servers, meters = (openpyxl.load_workbook(folder / f, read_only=True, data_only=True) for f in ('ServerData.xlsx', 'MeterData.xlsx'))
data = {'start': START.isoformat(), 'servers': {}, 'site': {}}
for name in servers.sheetnames:
    if name == 'Coolant':
        continue
    all_ = list(rows(servers, name))
    data['servers'][name.replace('svr', 'srv')] = {k: series([(r[0], r[c]) for r in all_], 2) for k, c in (('power', 1), ('cpu1_power', 3), ('cpu2_power', 5), ('cpu1_temp', 7), ('cpu2_temp', 9))}
data['site']['tank'] = series([(r[0], r[1]) for r in rows(servers, 'Coolant')], 2)
data['site']['full'] = series([(r[0], r[2]) for r in rows(meters, 'Meter 1 (DC FULL)')], 4)
data['site']['it'] = series([(r[0], r[2]) for r in rows(meters, 'Meter 2 (DC IT)')], 4)
total = {k: sum(x or 0 for x in data['site'][k]['v']) for k in ('full', 'it')}
print({k: round(v, 1) for k, v in total.items()}, 'PUE', round(total['full'] / total['it'], 4), 'published in the workbook: 48640.4, 41845.1, 1.1624')
assert len(data['servers']) == 10 and abs(total['full'] / total['it'] - 1.1624) < 0.01
out.mkdir(parents=True, exist_ok=True)
(out / 'lulea.json').write_text(json.dumps(data, separators=(',', ':')))
