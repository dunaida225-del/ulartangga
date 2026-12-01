# Ular Tangga 3D — Website

Game ular tangga papan 100 petak beneran 3D (Three.js) yang bisa dimainkan:

- **Online via kode invite** — satu pemain membuat room dan mendapat kode 6 karakter,
  pemain kedua membuka link website yang sama dan memasukkan kode itu untuk bergabung.
  Semua lemparan dadu diacak & divalidasi oleh **server** (giliran, lempar lagi saat
  dapat 6, tangga/ular, pantulan di petak 100, kemenangan).
- **Vs Komputer** — main sendiri melawan CPU.
- **Lokal 2–4 pemain** — satu perangkat, tiap pemain bisa Manusia atau Komputer.

Aturan: dapat 6 → lempar lagi · berhenti di kaki tangga → naik · kena kepala ular →
meluncur turun · harus mendarat **pas** di petak 100 (kelebihan memantul balik).

Tanpa dependensi sama sekali — server-nya Node.js murni, tidak perlu `npm install`.

## Jalan di lokal

```bash
node server.js
```

Lalu buka <http://localhost:5176>. Port bisa diganti lewat env `PORT`
(mis. `PORT=8080 node server.js`). Untuk main online berdua dari HP, kedua pemain
harus bisa membuka alamat server yang sama (satu jaringan Wi-Fi untuk uji lokal,
atau alamat publik setelah deploy).

## Deploy (host Node yang prosesnya selalu jalan)

Paket ini ditujukan untuk host Node **persisten** — proses server harus tetap hidup
selama permainan karena state room disimpan di memori proses.

### Contoh: Render (free tier)

1. Upload isi folder ini ke repo GitHub (atau pakai fitur deploy dari repo).
2. Di Render: **New → Web Service**, hubungkan repo tersebut.
3. Isi:
   - **Build Command:** kosongkan (tidak ada yang perlu dibangun)
   - **Start Command:** `node server.js`
   - **Instance Type:** Free
4. Deploy. Render memberi URL publik (mis. `https://ular-tangga-3d.onrender.com`) —
   bagikan link itu; temanmu tinggal membukanya dan memasukkan kode room.

Catatan free tier Render: layanan bisa "tidur" setelah lama tidak dipakai; bangunnya
butuh beberapa puluh detik, dan saat proses restart semua room yang sedang berjalan
akan hilang. Itu batasan wajar untuk main santai.

Host lain yang cocok: Railway, Fly.io, VPS kecil, atau komputer rumah yang selalu
nyala — apa pun yang menjalankan `node server.js` terus-menerus.

### Kenapa BUKAN Vercel murni?

Vercel (mode serverless) **tidak cocok** untuk room live game ini: fungsi serverless
bisa tidur dan di-daur-ulang kapan saja, dan tiap instance punya memori sendiri-sendiri.
Akibatnya state room (yang disimpan in-memory di `server.js`) bisa hilang di tengah
permainan atau tidak konsisten antar-pemain. Jadi jangan deploy paket ini sebagai
fungsi serverless Vercel — pakai host Node persisten seperti di atas.

## Struktur

```
ular-tangga-web/
├── server.js        # server HTTP + API room (in-memory, TTL room 30 menit)
├── public/
│   ├── index.html   # halaman utama
│   ├── style.css    # tampilan (responsif mobile, mode imersif)
│   └── game.js      # papan 3D + logika klien + polling online
└── README.md
```

## API room (JSON)

| Endpoint | Fungsi |
|---|---|
| `POST /api/rooms` | Buat room → `{ code, token, playerIndex, state }` |
| `POST /api/rooms/join` | Gabung room `{ code }` (atau sambung ulang dengan `token` lama) |
| `GET /api/rooms/state?code=&token=` | Ambil state terbaru (client polling ±1,5 detik) |
| `POST /api/rooms/roll` | Lempar dadu — server yang mengacak & memvalidasi |
| `POST /api/rooms/resign` | Menyerah |
| `POST /api/rooms/rematch` | Minta main ulang (perlu persetujuan kedua pemain) |
| `POST /api/rooms/leave` | Keluar room |

Pemain diidentifikasi dengan token acak per pemain (disimpan client di
`localStorage`). Room yang tidak aktif lebih dari 30 menit dihapus otomatis.

## Responsif mobile

Layout dirancang untuk HP (lebar ±360–430px): papan 3D memenuhi lebar layar,
tombol Lempar Dadu dan indikator giliran persegi di kirinya berukuran besar dan
mudah diketuk, panel posisi pemain berupa chip horizontal yang tidak menutupi papan,
tidak ada scroll halaman saat bermain, dan ada mode imersif layar penuh di dalam
halaman dengan kontrol ikon melayang.

---

LANEXA ID
