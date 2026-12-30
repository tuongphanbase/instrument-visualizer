# CBFdataset v1.2, CC BY 4.0: Changhong Wang, Emmanouil Benetos, Elaine Chew (2020), zenodo.org/records/5744336
# Đã đổi so với bản gốc: mỗi bản thu lấy tối đa 75 giây ở giữa, đổi sang 16 kHz một kênh FLAC.
import hashlib, json, os, re, subprocess, zipfile
import numpy as np, soundfile as sf
from scipy.signal import resample_poly
URL = os.environ.get('NGUON', 'https://zenodo.org/records/5744336/files/CBFdataset.zip?download=1')
MD5 = os.environ.get('MD5', '65b46c9cda48ee3cc1e2cdeef77647df')
subprocess.run(['curl', '-fL', '--retry', '8', '--retry-all-errors', '-C', '-', '-o', 'goc.zip', URL], check=True)
h = hashlib.md5()
with open('goc.zip', 'rb') as f:
    for b in iter(lambda: f.read(1 << 22), b''): h.update(b)
if h.hexdigest() != MD5: raise SystemExit('Tệp tải về sai md5')
z = zipfile.ZipFile('goc.zip'); ten = sorted(n for n in z.namelist() if '__MACOSX' not in n and not os.path.basename(n).startswith('.'))
dai = {}
for n in ten:
    if n.lower().endswith(('.wav', '.flac')):
        with z.open(n) as f: i = sf.info(f); dai[n] = i.frames / i.samplerate
if not dai: raise SystemExit('Không tìm thấy bản thu nào. Tên đầu tiên: ' + ', '.join(ten[:20]))
muc = 75.0
while sum(min(d, muc) for d in dai.values()) > 4500: muc *= 0.85  # cả bộ tối đa 75 phút
ds = []
for k, (n, d) in enumerate(dai.items()):
    with z.open(n) as f: x, sr = sf.read(f, dtype='float32', always_2d=True)
    m = int(min(d, muc) * sr); a = (len(x) - m) // 2; g = np.gcd(sr, 16000)
    y = np.clip(resample_poly(x[a:a + m].mean(1), 16000 // g, sr // g), -1, 1)
    p = 'sao/%04d_%s.flac' % (k, re.sub(r'[^A-Za-z0-9]+', '_', os.path.splitext(n)[0])[-80:])
    os.makedirs('sao', exist_ok=True); sf.write(p, y, 16000, subtype='PCM_16')
    ds.append([p, hashlib.md5(open(p, 'rb').read()).hexdigest(), n, round(d, 1), round(len(y) / 16000, 1)])
for n in ten:
    if re.search(r'(readme|licen[sc]e)[^/]*$', n, re.I) and z.getinfo(n).file_size < 200000: open('sao/' + os.path.basename(n), 'wb').write(z.read(n))
phut = round(sum(d[4] for d in ds) / 60, 1)
json.dump({'nguon': 'https://zenodo.org/records/5744336', 'giay_phep': 'CC BY 4.0', 'tac_gia': 'Changhong Wang, Emmanouil Benetos, Elaine Chew', 'phut': phut, 'tep': ds, 'trong_zip': ten[:3000]}, open('sao/xong.json', 'w'), indent=0, ensure_ascii=False)
print('XONG', len(ds), 'bản thu,', phut, 'phút,', round(sum(os.path.getsize(d[0]) for d in ds) / 1e6), 'MB')
