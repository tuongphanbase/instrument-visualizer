# DanBau-Notes v1.0, CC BY 4.0: Hồ T. T. T., Nguyễn T. H. P., Trương T. D., Nguyễn T. Đ., Phạm T. H. N. (2026), zenodo.org/records/24722656
# Đã đổi so với bản gốc: chọn một phần bản thu, đổi sang 16 kHz một kênh FLAC. Không lấy thư mục consent.
import hashlib, io, json, os, re, subprocess, zipfile
import numpy as np, soundfile as sf
from scipy.signal import resample_poly
URL = 'https://zenodo.org/records/24722656/files/DanBau_Dataset_v1.zip?download=1'
MD5 = 'f8416c835e729a6134da230553cc2d61'
subprocess.run(['curl', '-fL', '--retry', '8', '--retry-all-errors', '-C', '-', '-o', 'goc.zip', URL], check=True)
h = hashlib.md5()
with open('goc.zip', 'rb') as f:
    for b in iter(lambda: f.read(1 << 22), b''): h.update(b)
if h.hexdigest() != MD5: raise SystemExit('Tệp tải về sai md5')
z = zipfile.ZipFile('goc.zip'); ds = []; giay = 0
for n in sorted(z.namelist()):
    if '/consent/' in n: continue
    ten = os.path.basename(n)
    if re.search(r'(LICENSE\.txt|README\.md|metadata_\w+\.csv|by_performer\.csv)$', n):
        os.makedirs('dan-bau', exist_ok=True); open('dan-bau/' + ten, 'wb').write(z.read(n)); continue
    m = re.search(r'/audio/(\w+)/.*?(P\d+)_(.+)_t(\d+)\.wav$', n)
    if not m or int(m[4]) > (3 if m[1] == 'exercises' else 2): continue
    x, sr = sf.read(io.BytesIO(z.read(n)), dtype='float32', always_2d=True)
    g = np.gcd(sr, 16000); y = np.clip(resample_poly(x.mean(1), 16000 // g, sr // g), -1, 1)
    thu = 'dan-bau/' + n.split('/audio/')[1].rsplit('/', 1)[0]; os.makedirs(thu, exist_ok=True); p = f'{thu}/{ten[:-4]}.flac'
    sf.write(p, y, 16000, subtype='PCM_16'); giay += len(y) / 16000
    ds.append([p, hashlib.md5(open(p, 'rb').read()).hexdigest()])
if not ds: raise SystemExit('Không tìm thấy bản thu nào')
json.dump({'nguon': 'https://zenodo.org/records/24722656', 'giay_phep': 'CC BY 4.0', 'phut': round(giay / 60, 1), 'tep': ds}, open('dan-bau/xong.json', 'w'), indent=0)
print('XONG', len(ds), 'bản thu,', round(giay / 60), 'phút,', round(sum(os.path.getsize(p) for p, _ in ds) / 1e6), 'MB')
