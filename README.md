# Backend Hannah Hotel

## Menyiapkan database

1. Pastikan layanan PostgreSQL aktif dan database yang tercantum pada file `.env` sudah dibuat.
2. Instal dependensi:

   ```powershell
   npm install
   ```

3. Buat seluruh tabel dari migration:

   ```powershell
   npm run db:migrate
   ```

4. Masukkan data awal (admin, kamar, pengaturan, dan galeri):

   ```powershell
   npm run db:seed
   ```

5. Jalankan API:

   ```powershell
   npm run dev
   ```

Periksa koneksi pada `http://localhost:5000/api/health`.

## Koneksi PostgreSQL Supabase (production)

Backend production menggunakan PostgreSQL melalui Session Pooler Supabase dengan TLS dan verifikasi sertifikat aktif. Gunakan parameter koneksi dari menu **Connect → Session pooler** di Supabase.

Simpan konfigurasi berikut sebagai environment variable pada hosting, atau di `.env.production` untuk pengujian production dari komputer lokal:

```dotenv
NODE_ENV=production
DB_HOST=<host-session-pooler>
DB_PORT=5432
DB_NAME=postgres
DB_USER=<user-session-pooler>
DB_PASSWORD=<password-database>
FRONTEND_ORIGIN=<url-frontend>
JWT_SECRET=<secret-minimal-32-karakter>
REVALIDATE_SECRET=<secret-minimal-32-karakter>
```

Sertifikat CA publik `prod-ca-2021.crt` diperlukan dalam repository agar tersedia saat deployment. Sertifikat dapat diperbarui dari [pengaturan SSL Supabase](https://supabase.com/docs/guides/platform/ssl-enforcement). Konfigurasi juga mendukung `DB_SSL_CA` berisi PEM jika hosting menyediakan sertifikat melalui environment variable. Verifikasi sertifikat selalu aktif pada production.

Environment variable `DB_*` diprioritaskan. Nama `POSTGRES_*` lama masih didukung pada production selama perpindahan konfigurasi hosting. Development dan test membaca `.env`, sedangkan production membaca `.env.production` jika berkas tersebut tersedia. Variabel yang sudah disediakan oleh hosting memiliki prioritas atas berkas lokal. Simpan password dan secret hanya di environment hosting atau berkas `.env*` yang diabaikan Git.

Sequelize CLI menggunakan konfigurasi yang sama dengan server. Untuk memeriksa status migration di production, jalankan:

```powershell
npm run db:status -- --env production
```

Jika tabel perlu disiapkan pada database baru, gunakan `npm run db:migrate -- --env production`. Jika data PostgreSQL lokal akan dipindahkan utuh, pulihkan backup database beserta riwayat migration terlebih dahulu. Periksa koneksi server melalui `/api/health`.

## Admin Painan dan Padang

Jalankan `npm run db:migrate` untuk menambahkan lokasi tanpa menghapus data lama. Seluruh kamar lama menjadi milik Painan. Email admin lama berubah menjadi `admin@hannahhotelpainan.com`; akun `admin@hannahhotelpadang.com` memakai password lama yang sama. Pada database baru, jalankan migration lalu seed; password awal keduanya `admin123`.

Jalankan dua terminal:

```powershell
# API Painan dan API publik: port 5000
npm run dev
```

```powershell
# API khusus Padang: port 5001
npm run dev:padang
```

Panel tersedia di `http://localhost:3000/adminPainan` dan `http://localhost:3000/adminPadang`. URL `/admin` mengarah ke `/adminPainan`. Keduanya memakai database dan penyimpanan gambar yang sama, dengan kamar dipisahkan berdasarkan lokasi akun. Server selalu menetapkan lokasi dan pencatat input; admin tidak dapat mengubah atau menghapus kamar lokasi lain. Sesi tiap lokasi memakai cookie terpisah.

Admin Padang saat ini memiliki Dashboard dan Manajemen Kamar. Admin Painan tetap memiliki seluruh menu yang sudah ada. Subtitle kamar Padang disimpan terpisah. Menu publik Kamar menawarkan `/rooms/padang` dan `/rooms/painan`; `/rooms` menampilkan kedua kelompok. Maksimal dua kamar pilihan per lokasi dapat tampil di beranda.

Dengan PostgreSQL, API, dan frontend aktif, jalankan `npm run test:locations` untuk memeriksa akun, login, pemisahan kamar, CRUD, dan route admin. Data kamar sementara dibersihkan setelah pengujian.

## Perintah database

| Perintah | Fungsi |
| --- | --- |
| `npm run db:status` | Menampilkan status migration. |
| `npm run db:migrate` | Menjalankan migration yang belum diterapkan. |
| `npm run db:migrate:undo` | Membatalkan satu migration terakhir. |
| `npm run db:migrate:undo:all` | Membatalkan seluruh migration. |
| `npm run db:seed` | Menjalankan seluruh seed data. |
| `npm run db:seed:undo` | Membatalkan seed terakhir. |
| `npm run db:seed:undo:all` | Membatalkan seluruh seed data. |
| `npm run db:reset` | Menghapus seed dan tabel, kemudian membuat serta mengisi ulang database. |

`db:reset` menghapus semua data pada database pengembangan. Jangan jalankan perintah tersebut pada database produksi.
