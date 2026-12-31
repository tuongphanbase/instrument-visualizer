# Lấy tiếng chim và côn trùng có giấy phép mở từ iNaturalist cho 23 nơi. Theo "API Recommended Practices": ~1 lượt/giây, dưới 5 GB/giờ.
import json, math, os, re, subprocess as sp, time, urllib.parse, urllib.request
import numpy as np
API = os.environ.get('API', 'https://api.inaturalist.org/v2/'); NGHI = float(os.environ.get('NGHI', '1.1'))
NOI = '''bac 20.9 105.8 200;hue 16.2 107.7 150;taynguyen 12.1 108.5 110;nam 11.1 107.1 130;borneo 5.5 116.8 250;tokyo 35.7 139.4 120
ghats 10.5 76.7 200;anh 51.3 -0.5 150;provence 43.6 5 200;bacau 60.3 22 350;kruger -24.5 30.9 200;kenya -1 36.9 250;madagascar -18.9 48.4 250
appalachia 38.5 -78.5 200;sonora 32.2 -111 150;costarica 10.2 -84.2 150;amazon -12.6 -69.5 350;saopaulo -23.6 -46 200;pampas -34.8 -58.4 180
sydney -33.7 151 120;darwin -12.8 132 350;newzealand -41.1 175 250;namcuc -63.5 -59 700'''
MO, NC = 'cc0,cc-by,cc-by-sa', 'cc-by-nc,cc-by-nc-sa'
os.makedirs('chim', exist_ok=True); LOI = []; T0 = time.time(); luot = [0.0]
def goi(duong, **q):
    f = q.pop('fields'); u = API + duong + '?' + urllib.parse.urlencode(q, safe=',') + '&fields=' + f
    for i in range(5):
        time.sleep(max(0, luot[0] + NGHI - time.time())); luot[0] = time.time()
        try:
            r = urllib.request.Request(u, headers={'User-Agent': 'tieng-chim-con-trung/1.0'})
            return json.load(urllib.request.urlopen(r, timeout=60))['results']
        except Exception as e: loi = repr(e); time.sleep(8 * (i + 1) * (NGHI > .5))
    LOI.append([u, loi]); return []
def ma(ten): return next((t['id'] for t in goi('taxa', q=ten, per_page=10, fields='(name:!t)') if t.get('name') == ten), None)
CHIM = ma('Aves'); CON = ','.join(str(i) for i in (ma('Orthoptera'), ma('Cicadidae')) if i)
DEM = ','.join(str(i) for i in (ma('Strigiformes'), ma('Caprimulgidae')) if i)
def dem(**q): return {r['taxon']['id']: r['count'] for r in goi('observations/species_counts', hrank='species', lrank='species', fields='(count:!t,taxon:(name:!t))', **q)}
def chon(o, nhom, n):   # loài gặp nhiều ở nơi đó và có bản thu được phép dùng
    co, thay = dem(taxon_id=nhom, sounds='true', per_page=80, **o), dem(taxon_id=nhom, per_page=80, **o)
    ds = list(co) + [t for t in thay if t not in co]
    if not ds: return []
    mo = dem(taxon_id=','.join(map(str, ds)), sounds='true', sound_license=MO + ',' + NC, per_page=200); l = math.log1p
    ds = sorted((t for t in ds if mo.get(t, 0) > (0 if t in co else 3)), key=lambda t: -(3 * l(co.get(t, 0)) + l(thay.get(t, 0)) + l(min(mo[t], 60))))
    return [{'loai': t, 'co_tieng': co.get(t, 0), 'gap': thay.get(t, 0), 'mo': mo[t]} for t in ds[:n]]
NOIDS = {}
for d in re.split(r'[;\n]', NOI):
    ten, la, lo, r = d.split(); o = dict(lat=la, lng=lo, radius=r)
    ch = chon(o, CHIM, 12); da = {x['loai'] for x in ch}
    NOIDS[ten] = {'lat': float(la), 'lng': float(lo), 'r': float(r), 'chim': ch + [x for x in chon(o, DEM, 3) if x['loai'] not in da], 'con': chon(o, CON, 12)}
    print(ten, len(NOIDS[ten]['chim']), len(NOIDS[ten]['con']), flush=True)
def luu(): json.dump({'noi': NOIDS, 'loai': LOAI, 'loi': LOI}, open('chim/du-lieu.json', 'w'), ensure_ascii=False, separators=(',', ':'))
LOAI = {}; luu()
gio = lambda rs: [[r['time_observed_at'][5:7], r['time_observed_at'][11:16], *(round(float(v), 1) for v in r['location'].split(','))] for r in rs if r.get('time_observed_at') and r.get('location')]
O = '(id:!t,quality_grade:!t,observed_on:!t,time_observed_at:!t,location:!t,place_guess:!t,taxon:(name:!t),sounds:(id:!t,file_url:!t,license_code:!t,attribution:!t))'
tai = [0, time.time()]
def nghe(url):   # trả về đoạn 30 giây rõ tiếng nhất và điểm rõ
    if tai[0] > 4e9: time.sleep(max(0, 3660 - (time.time() - tai[1]))); tai[:] = [0, time.time()]
    if sp.run(['curl', '-sfL', '--max-time', '120', '--max-filesize', '14000000', '-A', 'tieng-chim-con-trung/1.0', '-o', 't.goc', url]).returncode: return None
    tai[0] += os.path.getsize('t.goc'); time.sleep(NGHI / 4)
    b = sp.run('ffmpeg -v error -i t.goc -t 150 -vn -ac 1 -ar 44100 -f s16le -'.split(), capture_output=True).stdout
    x = np.frombuffer(b[:len(b) // 2 * 2], np.int16).astype('f4') / 32768
    if len(x) < 44100 * 3: return None
    n = len(x) // 1024; S = np.abs(np.fft.rfft(x[:n * 1024].reshape(n, 1024) * np.hanning(1024), axis=1))[:, 16:420] ** 2 + 1e-12
    e = 10 * np.log10(S / np.median(S, 1, keepdims=True)).max(1); w = min(n, 1292)   # đỉnh so với nền trong từng khung
    c = np.convolve(e, np.ones(w) / w, 'valid'); i = int(c.argmax())
    return float(c[i]) - 40 * float((np.abs(x) > .99).mean() > .001), i * 1024 / 44100, len(x) / 44100
tat = {}
for ten, v in NOIDS.items():
    for x in v['chim'] + v['con']: tat.setdefault(x['loai'], []).append(v)
for k, (t, vs) in enumerate(tat.items()):
    if time.time() - T0 > 5 * 3600: LOI.append(['het gio', k]); break
    try:
        v = vs[0]; L = LOAI[t] = {'ban': []}
        L['luc'] = gio(goi('observations', taxon_id=t, sounds='true', per_page=200, fields='(time_observed_at:!t,location:!t)'))
        if len(L['luc']) > 150: L['gan'] = {n: gio(goi('observations', taxon_id=t, sounds='true', lat=w['lat'], lng=w['lng'], radius=800, per_page=200, fields='(time_observed_at:!t,location:!t)')) for n, w in NOIDS.items() if w in vs}
        ung = []
        for gp, bk in ((MO, 1500), (MO, 0), (NC, 1500), (NC, 0)):
            if len(ung) >= 4: break
            ung += [r for r in goi('observations', taxon_id=t, sounds='true', sound_license=gp, order_by='votes', per_page=12, fields=O, **(dict(lat=v['lat'], lng=v['lng'], radius=bk) if bk else {})) if r['id'] not in {u['id'] for u in ung}]
        diem = []
        for r in sorted(ung, key=lambda r: (r.get('quality_grade') != 'research'))[:4]:
            s = next((s for s in r['sounds'] if s.get('license_code') in (MO + ',' + NC).split(',') and s.get('file_url')), None)
            if not s: continue
            d = nghe(s['file_url'])
            if not d: continue
            f = f"chim/{t}-{s['id']}.ogg"
            sp.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(d[1]), '-t', '30', '-i', 't.goc', '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '80k', f], check=True)
            diem.append([d[0], f, {**{a: r.get(a) for a in ('id', 'quality_grade', 'time_observed_at', 'observed_on', 'location', 'place_guess')}, 'ten': r['taxon']['name'], 'tieng': s, 'tu': round(d[1], 2), 'dai': round(d[2], 1), 'ro': round(d[0], 1)}])
        diem.sort(key=lambda a: -a[0]); L['ban'] = [a[2] for a in diem[:2]]
        for a in diem[2:]: os.remove(a[1])
    except Exception as e: LOI.append([t, repr(e)])
    if k % 20 == 0: luu(); print(k, len(tat), round(tai[0] / 1e6), 'MB', len(LOI), 'loi', flush=True)
ids = list(LOAI)
for i in range(0, len(ids), 30):
    for tieng in ('vi', 'en'):
        for r in goi('taxa/' + ','.join(map(str, ids[i:i + 30])), locale=tieng, fields='(name:!t,preferred_common_name:!t,ancestor_ids:!t)'):
            if r['id'] in LOAI: LOAI[r['id']].update({'ten': r['name'], tieng: r.get('preferred_common_name'), 'to': r.get('ancestor_ids')})
luu(); print('XONG', len(NOIDS), 'noi,', len(LOAI), 'loai,', sum(len(L['ban']) for L in LOAI.values()), 'ban thu,', len(LOI), 'loi')
