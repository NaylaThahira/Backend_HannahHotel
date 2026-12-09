'use strict';

const bcrypt = require('bcryptjs');

/**
 * Complete Idempotent Admin Snapshot Seeder (Painan & Padang)
 * - Seeds active branch admins (`adminpainan`, `adminpadang`) and removes unused `admin@hannahhotel.com`.
 * - Seeds all real Admin-entered Rooms, Facilities, Galleries, and Settings for Painan & Padang.
 * - Seeds all Painan Packages including `Nayla's Meeting Room` and the 8 official packages extracted from
 *   the Google Drive `Painan / Fasilitas Paket` folder (`arisan`, `birthday`, `engagement`, `gradu`, `gym`, `meeting`).
 * - 100% idempotent: safe to run repeatedly on an existing or fresh PostgreSQL database.
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();
    const defaultPasswordHash = await bcrypt.hash('12345', 10);

    // -------------------------------------------------------------------------
    // 1. ADMINS (Painan & Padang only — remove legacy unused admin@hannahhotel.com)
    // -------------------------------------------------------------------------
    await queryInterface.bulkDelete('Admins', { email: 'admin@hannahhotel.com' });

    const adminSpecs = [
      {
        name: 'Admin Painan',
        email: 'admin@hannahhotelpainan.com',
        username: 'adminpainan',
        role: 'superadmin',
        location: 'painan',
      },
      {
        name: 'Admin Padang',
        email: 'admin@hannahhotelpadang.com',
        username: 'adminpadang',
        role: 'admin',
        location: 'padang',
      },
    ];

    const adminIdByLocation = {};
    for (const spec of adminSpecs) {
      const [rows] = await queryInterface.sequelize.query(
        'SELECT id FROM "Admins" WHERE email = :email OR username = :username LIMIT 1',
        { replacements: { email: spec.email, username: spec.username } }
      );
      if (rows.length > 0) {
        adminIdByLocation[spec.location] = rows[0].id;
        await queryInterface.sequelize.query(
          `UPDATE "Admins"
           SET name = :name, email = :email, username = :username, role = :role, location = :location, "updatedAt" = :now
           WHERE id = :id`,
          { replacements: { ...spec, now, id: rows[0].id } }
        );
      } else {
        const [inserted] = await queryInterface.sequelize.query(
          `INSERT INTO "Admins" (name, email, username, password, role, location, "createdAt", "updatedAt")
           VALUES (:name, :email, :username, :password, :role, :location, :now, :now)
           RETURNING id`,
          { replacements: { ...spec, password: defaultPasswordHash, now } }
        );
        adminIdByLocation[spec.location] = inserted[0].id;
      }
    }

    // -------------------------------------------------------------------------
    // 2. ROOMS (4 Painan + 3 Padang)
    // -------------------------------------------------------------------------
    const rooms = [
      {
        name: 'Superior Room',
        location: 'painan',
        price: 'Rp565.888',
        description:
          'Kamar nyaman dengan fasilitas lengkap untuk perjalanan bisnis maupun liburan Anda.',
        imageUrl: '/uploads/rooms/1787317458659-389315731.webp',
        detailImageUrls: [],
        isFeatured: false,
        facilities: [
          { name: 'AC', icon: 'Wind' },
          { name: 'Kamar Mandi Dalam', icon: 'Droplets' },
          { name: 'Water Heater', icon: 'Thermometer' },
          { name: 'Single Bed dan Double Bed', icon: 'Bed' },
          { name: 'TV', icon: 'Tv' },
        ],
      },
      {
        name: 'Deluxe Room',
        location: 'painan',
        price: 'Rp656.888',
        description:
          'Ruang lebih luas dengan interior elegan untuk pengalaman menginap yang istimewa.',
        imageUrl: '/uploads/rooms/1787317962818-894663162.webp',
        detailImageUrls: [],
        isFeatured: false,
        facilities: [
          { name: 'TV', icon: 'Tv' },
          { name: 'AC', icon: 'Wind' },
          { name: 'King Size Bed', icon: 'Bed' },
        ],
      },
      {
        name: 'Executive Family Room',
        location: 'painan',
        price: 'Rp858.000',
        description:
          'Kenyamanan ekstra untuk keluarga tercinta. Kamar yang dirancang untuk menampung keluarga dengan ruang gerak yang lega.',
        imageUrl: '/uploads/rooms/1787317864683-33606324.webp',
        detailImageUrls: [],
        isFeatured: true,
        facilities: [
          { name: 'King Size dan Single Bed', icon: 'Bed' },
          { name: 'Wi-Fi', icon: 'Wifi' },
          { name: 'TV', icon: 'Tv' },
          { name: 'Water Heater', icon: 'Droplets' },
          { name: 'AC', icon: 'Wind' },
          { name: 'Pembuat Kopi', icon: 'Coffee' },
          { name: 'Bathub', icon: 'Droplets' },
          { name: 'Sofa', icon: 'Sofa' },
        ],
      },
      {
        name: 'Junior Suite Room',
        location: 'painan',
        price: 'Rp865.888',
        description: 'Kamar Junior Suite Room',
        imageUrl: '/uploads/rooms/1787317359561-171949525.webp',
        detailImageUrls: [],
        isFeatured: true,
        facilities: [
          { name: 'Water Heater', icon: 'Droplets' },
          { name: 'AC', icon: 'Wind' },
          { name: 'TV', icon: 'Tv' },
          { name: 'Wi-Fi', icon: 'Wifi' },
          { name: 'Bathub', icon: 'Droplets' },
          { name: 'Sofa', icon: 'Sofa' },
        ],
      },
      {
        name: 'Superior King',
        location: 'padang',
        price: '± Rp288.000',
        description:
          "Kamar modern dengan tempat tidur King, Smart TV, meja kerja, dan suasana tenang berprinsip Syari'ah.",
        imageUrl: '/uploads/rooms/padang-superior-king-main.webp',
        detailImageUrls: [
          '/uploads/rooms/padang-superior-king-1.webp',
          '/uploads/rooms/padang-superior-king-2.webp',
          '/uploads/rooms/padang-superior-king-3.webp',
        ],
        isFeatured: true,
        facilities: [
          { name: 'Tempat Tidur King', icon: 'Bed' },
          { name: 'AC', icon: 'Wind' },
          { name: 'Smart TV', icon: 'Tv' },
          { name: 'Wi-Fi Gratis', icon: 'Wifi' },
          { name: 'Ketel Listrik & Air Mineral', icon: 'Coffee' },
          { name: 'Kamar Mandi Shower', icon: 'Droplets' },
          { name: 'Bebas Asap Rokok', icon: 'CigaretteOff' },
        ],
      },
      {
        name: 'Superior Twin',
        location: 'padang',
        price: '± Rp288.000',
        description:
          'Kamar praktis dengan dua tempat tidur single, ideal untuk rekan perjalanan bisnis maupun keluarga.',
        imageUrl: '/uploads/rooms/padang-superior-twin-main.webp',
        detailImageUrls: [
          '/uploads/rooms/padang-superior-twin-1.webp',
          '/uploads/rooms/padang-superior-twin-2.webp',
          '/uploads/rooms/padang-superior-twin-3.webp',
          '/uploads/rooms/padang-superior-twin-4.webp',
        ],
        isFeatured: false,
        facilities: [
          { name: '2 Tempat Tidur Twin', icon: 'Bed' },
          { name: 'AC', icon: 'Wind' },
          { name: 'Smart TV', icon: 'Tv' },
          { name: 'Wi-Fi Gratis', icon: 'Wifi' },
          { name: 'Ketel Listrik & Air Mineral', icon: 'Coffee' },
          { name: 'Kamar Mandi Shower', icon: 'Droplets' },
          { name: 'Bebas Asap Rokok', icon: 'CigaretteOff' },
        ],
      },
      {
        name: 'Deluxe King',
        location: 'padang',
        price: '± Rp338.000',
        description:
          'Kamar lebih luas dengan tempat tidur King dan ruang gerak ekstra untuk kenyamanan istirahat maksimal.',
        imageUrl: '/uploads/rooms/padang-deluxe-king-main.webp',
        detailImageUrls: [
          '/uploads/rooms/padang-deluxe-king-1.webp',
          '/uploads/rooms/padang-deluxe-king-2.webp',
          '/uploads/rooms/padang-deluxe-king-3.webp',
        ],
        isFeatured: true,
        facilities: [
          { name: 'Tempat Tidur King Luas', icon: 'Bed' },
          { name: 'Ruang Lebih Lega', icon: 'Check' },
          { name: 'AC', icon: 'Wind' },
          { name: 'Smart TV', icon: 'Tv' },
          { name: 'Wi-Fi Gratis', icon: 'Wifi' },
          { name: 'Ketel Listrik & Air Mineral', icon: 'Coffee' },
          { name: 'Kamar Mandi Shower', icon: 'Droplets' },
          { name: 'Bebas Asap Rokok', icon: 'CigaretteOff' },
        ],
      },
    ];

    for (const room of rooms) {
      const createdByAdminId = adminIdByLocation[room.location] || null;
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM "Rooms" WHERE location = :location AND name = :name LIMIT 1',
        { replacements: { location: room.location, name: room.name } }
      );
      if (existing.length > 0) {
        await queryInterface.sequelize.query(
          `UPDATE "Rooms"
           SET price = :price, description = :description, "imageUrl" = :imageUrl,
               "detailImageUrls" = :detailImageUrls::json, "isFeatured" = :isFeatured,
               facilities = :facilities::json, "createdByAdminId" = :createdByAdminId, "updatedAt" = :now
           WHERE id = :id`,
          {
            replacements: {
              id: existing[0].id,
              price: room.price,
              description: room.description,
              imageUrl: room.imageUrl,
              detailImageUrls: JSON.stringify(room.detailImageUrls),
              isFeatured: room.isFeatured,
              facilities: JSON.stringify(room.facilities),
              createdByAdminId,
              now,
            },
          }
        );
      } else {
        await queryInterface.bulkInsert('Rooms', [
          {
            name: room.name,
            location: room.location,
            price: room.price,
            description: room.description,
            imageUrl: room.imageUrl,
            detailImageUrls: JSON.stringify(room.detailImageUrls),
            isFeatured: room.isFeatured,
            facilities: JSON.stringify(room.facilities),
            createdByAdminId,
            createdAt: now,
            updatedAt: now,
          },
        ]);
      }
    }

    // -------------------------------------------------------------------------
    // 3. FACILITIES (7 Painan + 4 Padang)
    // -------------------------------------------------------------------------
    const facilities = [
      {
        name: 'Room',
        location: 'painan',
        description:
          'Kamar nyaman dan luas dengan berbagai pilihan tipe untuk kebutuhan Anda.',
        icon: 'BedDouble',
        imageUrl: null,
        facilities: [],
      },
      {
        name: 'Meeting Room',
        location: 'painan',
        description:
          'Ruang pertemuan berfasilitas lengkap untuk acara bisnis dan sosial.',
        icon: 'Users',
        imageUrl: null,
        facilities: [],
      },
      {
        name: 'Cafe Resto',
        location: 'painan',
        description:
          'Tempat bersantai menikmati sajian lezat dan kopi berkualitas.',
        icon: 'Coffee',
        imageUrl: null,
        facilities: [],
      },
      {
        name: 'Swimming Pool',
        location: 'painan',
        description:
          'Area kolam renang yang bersih untuk bersantai bersama keluarga.',
        icon: 'Waves',
        imageUrl: null,
        facilities: [],
      },
      {
        name: 'Fitness Centre',
        location: 'painan',
        description:
          'Peralatan kebugaran modern untuk menjaga rutinitas sehat Anda.',
        icon: 'Dumbbell',
        imageUrl: null,
        facilities: [],
      },
      {
        name: 'Free WiFi',
        location: 'painan',
        description: 'Internet cepat gratis tersedia di seluruh area hotel.',
        icon: 'Wifi',
        imageUrl: null,
        facilities: [],
      },
      {
        name: 'Free Parking',
        location: 'painan',
        description: 'Area parkir luas dan aman khusus untuk tamu hotel.',
        icon: 'Car',
        imageUrl: null,
        facilities: [],
      },
      {
        name: "Mushola Syari'ah",
        location: 'padang',
        description:
          'Ruang ibadah luas, sejuk, dan bersih dengan perlengkapan salat serta akses wudhu yang nyaman.',
        icon: 'Sparkles',
        imageUrl: '/uploads/facilities/padang-mushola.webp',
        facilities: [
          { name: 'Karpet Sajadah Bersih', icon: 'Check' },
          { name: 'Ruangan Sejuk', icon: 'Wind' },
          { name: 'Perlengkapan Ibadah', icon: 'Sparkles' },
        ],
      },
      {
        name: 'Lobi & Resepsionis 24 Jam',
        location: 'padang',
        description:
          'Area tunggu ber-AC dengan sofa nyaman serta layanan resepsionis yang siap melayani setiap saat.',
        icon: 'ShieldCheck',
        imageUrl: '/uploads/facilities/padang-resepsionis.webp',
        facilities: [
          { name: 'Resepsionis 24 Jam', icon: 'ShieldCheck' },
          { name: 'Sofa Ruang Tunggu', icon: 'Check' },
          { name: 'Lobi Ber-AC', icon: 'Wind' },
        ],
      },
      {
        name: 'Area Parkir Tamu',
        location: 'padang',
        description:
          'Fasilitas parkir kendaraan tamu di area belakang gedung yang tertata dan aman.',
        icon: 'Car',
        imageUrl: '/uploads/facilities/padang-lounge-parkir.webp',
        facilities: [
          { name: 'Parkir Belakang Gedung', icon: 'Car' },
          { name: 'Lingkungan Aman', icon: 'ShieldCheck' },
        ],
      },
      {
        name: 'Smart TV & Wi-Fi Cepat',
        location: 'padang',
        description:
          'Hiburan Smart TV di setiap kamar serta koneksi internet nirkabel cepat di seluruh area hotel.',
        icon: 'Wifi',
        imageUrl: '/uploads/facilities/padang-smart-tv-wifi.webp',
        facilities: [
          { name: 'Smart TV', icon: 'Tv' },
          { name: 'Wi-Fi Gratis', icon: 'Wifi' },
        ],
      },
    ];

    for (const fac of facilities) {
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM "Facilities" WHERE location = :location AND name = :name LIMIT 1',
        { replacements: { location: fac.location, name: fac.name } }
      );
      if (existing.length > 0) {
        await queryInterface.sequelize.query(
          `UPDATE "Facilities"
           SET description = :description, icon = :icon, "imageUrl" = :imageUrl,
               facilities = :facilities::json, "updatedAt" = :now
           WHERE id = :id`,
          {
            replacements: {
              id: existing[0].id,
              description: fac.description,
              icon: fac.icon,
              imageUrl: fac.imageUrl,
              facilities: JSON.stringify(fac.facilities),
              now,
            },
          }
        );
      } else {
        await queryInterface.bulkInsert('Facilities', [
          {
            name: fac.name,
            location: fac.location,
            description: fac.description,
            icon: fac.icon,
            imageUrl: fac.imageUrl,
            facilities: JSON.stringify(fac.facilities),
            createdAt: now,
            updatedAt: now,
          },
        ]);
      }
    }

    // -------------------------------------------------------------------------
    // 4. GALLERIES (7 Painan + 8 Padang)
    // -------------------------------------------------------------------------
    const galleries = [
      {
        title: 'Hannah Hotel',
        imageUrl: '/uploads/galleries/1787318370784-436432644.webp',
        location: 'painan',
      },
      {
        title: 'Swimming Pool',
        imageUrl: '/uploads/galleries/1787318400757-574748046.webp',
        location: 'painan',
      },
      {
        title: 'Azzam Meeting Room (15 Orang)',
        imageUrl: '/uploads/galleries/1787318498937-594026970.webp',
        location: 'painan',
      },
      {
        title: 'Nayla Meeting Room (100 Orang)',
        imageUrl: '/uploads/galleries/1787318553996-104940770.webp',
        location: 'painan',
      },
      {
        title: 'Salsabila Meeting Room (200 Orang)',
        imageUrl: '/uploads/galleries/1787318593690-600369213.webp',
        location: 'painan',
      },
      {
        title: 'Cafe & Resto',
        imageUrl: '/uploads/galleries/1787318620936-743444352.webp',
        location: 'painan',
      },
      {
        title: 'Fitness Centre',
        imageUrl: '/uploads/galleries/1787318712569-520701961.webp',
        location: 'painan',
      },
      {
        title: 'Lobi & Resepsionis',
        imageUrl: '/uploads/galleries/padang-gallery-lobby-1.webp',
        location: 'padang',
      },
      {
        title: 'Area Penerimaan Tamu',
        imageUrl: '/uploads/galleries/padang-gallery-lobby-2.webp',
        location: 'padang',
      },
      {
        title: 'Ruang Tunggu Lobi',
        imageUrl: '/uploads/galleries/padang-gallery-lobby-3.webp',
        location: 'padang',
      },
      {
        title: "Mushola Syari'ah",
        imageUrl: '/uploads/galleries/padang-gallery-mushola-1.webp',
        location: 'padang',
      },
      {
        title: 'Interior Mushola',
        imageUrl: '/uploads/galleries/padang-gallery-mushola-2.webp',
        location: 'padang',
      },
      {
        title: 'Kamar Deluxe King',
        imageUrl: '/uploads/galleries/padang-gallery-deluxe-king.webp',
        location: 'padang',
      },
      {
        title: 'Kamar Superior King',
        imageUrl: '/uploads/galleries/padang-gallery-superior-king.webp',
        location: 'padang',
      },
      {
        title: 'Kamar Superior Twin',
        imageUrl: '/uploads/galleries/padang-gallery-superior-twin.webp',
        location: 'padang',
      },
    ];

    for (const gal of galleries) {
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM "Galleries" WHERE location = :location AND TRIM(title) = :title LIMIT 1',
        { replacements: { location: gal.location, title: gal.title } }
      );
      if (existing.length > 0) {
        await queryInterface.sequelize.query(
          'UPDATE "Galleries" SET title = :title, "imageUrl" = :imageUrl, "updatedAt" = :now WHERE id = :id',
          { replacements: { id: existing[0].id, title: gal.title, imageUrl: gal.imageUrl, now } }
        );
      } else {
        await queryInterface.bulkInsert('Galleries', [
          {
            title: gal.title,
            imageUrl: gal.imageUrl,
            location: gal.location,
            createdAt: now,
            updatedAt: now,
          },
        ]);
      }
    }

    // -------------------------------------------------------------------------
    // 5. PACKAGES (Painan: Nayla's Meeting Room + 8 Official Drive Packages)
    // -------------------------------------------------------------------------
    const packages = [
      {
        name: "Nayla's Meeting Room",
        category: 'Meeting & MICE',
        location: 'painan',
        price: 'Rp2.700.000',
        description: '-',
        included: [],
        imageUrl: '',
      },
      {
        name: 'Halfday Meeting',
        category: 'Meeting & MICE',
        location: 'painan',
        price: 'Rp150.000 / pax',
        description:
          "Solusi praktis untuk rapat, sosialisasi, atau diskusi bisnis setengah hari di Hannah Hotel Syari'ah Painan. Tersedia ruang meeting nyaman mulai pukul 08.00 hingga 12.00 WIB lengkap dengan perangkat presentasi, tata suara, serta sajian coffee break dan makan siang.",
        included: [
          'Penggunaan Ruang Meeting (08.00 – 12.00 WIB)',
          '1x Coffee Break',
          '1x Lunch',
          'Free Ruangan',
          'Free Infocus + Sound System',
        ],
        imageUrl: '/uploads/packages/painan-pkg-meeting.webp',
      },
      {
        name: 'Fullday Meeting',
        category: 'Meeting & MICE',
        location: 'painan',
        price: 'Rp200.000 / pax',
        description:
          "Dirancang untuk agenda rapat kerja, pelatihan, maupun seminar sehari penuh (08.00 – 17.00 WIB) di Hannah Hotel Syari'ah Painan. Dilengkapi dukungan perangkat presentasi lengkap serta dua kali sajian coffee break dan makan siang untuk menjaga fokus peserta sepanjang hari.",
        included: [
          'Penggunaan Ruang Meeting (08.00 – 17.00 WIB)',
          '2x Coffee Break',
          '1x Lunch',
          'Free Ruangan',
          'Free Infocus + Sound System',
        ],
        imageUrl: '/uploads/packages/painan-pkg-meeting.webp',
      },
      {
        name: 'Fullboard Meeting',
        category: 'Meeting & MICE',
        location: 'painan',
        price: 'Rp500.000 / pax',
        description:
          "Paket rapat menyeluruh untuk instansi, perusahaan, dan kegiatan rakernas di Hannah Hotel Syari'ah Painan. Mencakup akomodasi kamar, penggunaan ruang pertemuan dari pagi hingga malam (08.00 – 22.00 WIB), fasilitas presentasi lengkap, serta sajian konsumsi lengkap sepanjang acara.",
        included: [
          'Akomodasi Kamar (Room)',
          'Penggunaan Ruang Meeting (08.00 – 22.00 WIB)',
          '2x Coffee Break',
          'Lunch & Dinner',
          'Free Ruangan',
          'Free Infocus + Sound System',
        ],
        imageUrl: '/uploads/packages/painan-pkg-meeting.webp',
      },
      {
        name: 'Paket Arisan',
        category: 'Arisan & Gathering',
        location: 'painan',
        price: 'Rp80.000 nett / orang',
        description:
          "Rayakan momen kebersamaan dan silaturahmi yang hangat bersama sahabat maupun rekan kerja di Kafe & Resto Hannah Hotel Syari'ah.",
        included: [
          'Buffet Lunch untuk 30 orang',
          'Free Karaoke (@venue Kafe & Resto)',
        ],
        imageUrl: '/uploads/packages/painan-pkg-arisan.webp',
      },
      {
        name: 'Birthday Package',
        category: 'Arisan & Gathering',
        location: 'painan',
        price: 'Rp99.000 nett / orang',
        description:
          "Rayakan momen ulang tahun penuh kebahagiaan bersama keluarga dan sahabat di Hannah Hotel Syari'ah Painan. Dilengkapi ruang privat eksklusif selama 6 jam, kue ulang tahun spesial, serta sajian prasmanan makan siang atau makan malam yang menggugah selera.",
        included: [
          'Special Lunch / Dinner Buffet',
          'Penggunaan Venue 6 Jam',
          'Free Flow Ice Tea',
          'Birthday Cake',
          'Free Private Room',
          'Minimal Pemesanan 30 Orang',
        ],
        imageUrl: '/uploads/packages/painan-pkg-birthday.webp',
      },
      {
        name: 'Graduation Package',
        category: 'Arisan & Gathering',
        location: 'painan',
        price: 'Rp75.000 nett / orang',
        description:
          "Abadikan momen kelulusan dan perpisahan sekolah, kampus, maupun angkatan dengan suasana nyaman dan tertata di Hannah Hotel Syari'ah Painan. Tersedia venue representatif selama 5 jam lengkap dengan sound system, welcome drink, dan sajian lunch box.",
        included: [
          'Lunch Box',
          'Free Standard Sound System',
          'Penggunaan Venue 5 Jam',
          'Free Welcome Drink',
          'Minimal Pemesanan 50 Pax',
        ],
        imageUrl: '/uploads/packages/painan-pkg-graduation.webp',
      },
      {
        name: 'Engagement Package',
        category: 'Wedding & Event',
        location: 'painan',
        price: 'Rp2.700.000 nett / paket',
        description:
          "Wujudkan momen lamaran yang khidmat, anggun, dan penuh kehangatan keluarga di Hannah Hotel Syari'ah Painan. Paket terkurasi ini mencakup jamuan prasmanan untuk 30 orang, penggunaan venue selama 4 jam, sound system standar, serta harga kamar spesial bagi keluarga.",
        included: [
          'Buffet Lunch atau Dinner untuk 30 Orang',
          'Penggunaan Venue 4 Jam',
          'Standard Sound System',
          'Harga Spesial Kamar untuk Keluarga',
        ],
        imageUrl: '/uploads/packages/painan-pkg-engagement.webp',
      },
      {
        name: 'Hannah Sport Centre (Promo Gym / Visit)',
        category: 'Sport & Wellness',
        location: 'painan',
        price: 'Rp15.000 / visit',
        description:
          "Jaga kebugaran dan bentuk tubuh ideal Anda di Hannah Sport Centre, Hannah Hotel Syari'ah Painan. Nikmati fasilitas fitness sepuasnya (Full Time) per kunjungan dengan peralatan lengkap dalam suasana latihan yang nyaman, bersih, dan aman.",
        included: [
          'Akses Fitness Full Time (Gym / Visit)',
          'Buka Senin – Jumat (10.00 – 22.00 WIB)',
          'Buka Sabtu – Minggu (07.00 – 19.00 WIB)',
          'Suasana Nyaman & Aman di Hannah Sport Centre',
        ],
        imageUrl: '/uploads/packages/painan-pkg-gym.webp',
      },
    ];

    for (const pkg of packages) {
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM "Packages" WHERE location = :location AND name = :name LIMIT 1',
        { replacements: { location: pkg.location, name: pkg.name } }
      );
      if (existing.length > 0) {
        await queryInterface.sequelize.query(
          `UPDATE "Packages"
           SET category = :category, price = :price, description = :description,
               included = :included::json, "imageUrl" = :imageUrl, "updatedAt" = :now
           WHERE id = :id`,
          {
            replacements: {
              id: existing[0].id,
              category: pkg.category,
              price: pkg.price,
              description: pkg.description,
              included: JSON.stringify(pkg.included),
              imageUrl: pkg.imageUrl,
              now,
            },
          }
        );
      } else {
        await queryInterface.bulkInsert('Packages', [
          {
            name: pkg.name,
            category: pkg.category,
            location: pkg.location,
            price: pkg.price,
            description: pkg.description,
            included: JSON.stringify(pkg.included),
            imageUrl: pkg.imageUrl,
            createdAt: now,
            updatedAt: now,
          },
        ]);
      }
    }

    // -------------------------------------------------------------------------
    // 6. SETTINGS (All 48 Settings for Painan & Padang — Upsert by key)
    // -------------------------------------------------------------------------
    const settings = [
      {
        key: 'branch_info_padang',
        value: JSON.stringify({
          id: 'padang',
          title: "Hannah Hotel Syari'ah Padang",
          imageUrl: '/uploads/branches/padang-lobby.webp',
          description:
            "Nikmati kenyamanan menginap di pusat Kota Padang dalam suasana tenang, bersih, dan mengedepankan nilai-nilai Syari'ah dengan akses strategis ke berbagai pusat aktivitas kota.",
          location:
            'Jl. Andalas No.94, Andalas, Kec. Padang Tim., Kota Padang, Sumatera Barat 25171',
        }),
      },
      {
        key: 'branch_info_painan',
        value: JSON.stringify({
          id: 'painan',
          title: "Hannah Hotel Syari'ah Painan",
          imageUrl: '/uploads/branches/painan-hero.webp',
          description:
            'Tempat peristirahatan yang hangat dan damai di pusat Kota Painan, dekat dengan berbagai destinasi bahari terbaik Pesisir Selatan.',
          location: 'Jl. Ilyas Yakub No.24, Painan, Pesisir Selatan',
        }),
      },
      {
        key: 'contact_padang_hotel_name',
        value: "Hannah Hotel Syari'ah Padang",
      },
      {
        key: 'contact_padang_address',
        value:
          'Jl. Andalas No.94, Andalas, Kec. Padang Tim., Kota Padang, Sumatera Barat 25171',
      },
      { key: 'contact_padang_phone', value: '0811 6670 024' },
      { key: 'contact_padang_email', value: '' },
      { key: 'contact_padang_map_latitude', value: '-0.9381099' },
      { key: 'contact_padang_map_longitude', value: '100.3867207' },
      {
        key: 'contact_padang_map_url',
        value:
          'https://www.google.com/maps/place/Hannah+Guest+House+Syariah/@-0.9381099,100.3867207,793m/data=!3m2!1e3!4b1!4m9!3m8!1s0x2fd4b9c5113c0d27:0x6092b8a1f60a81ad!5m2!4m1!1i2!8m2!3d-0.9381099!4d100.3867207!16s%2Fg%2F11wjbcb_h_?entry=ttu',
      },
      { key: 'contact_padang_map_label', value: 'Buka di Google Maps' },
      {
        key: 'facilities_subtitle',
        value:
          'Nikmati rangkaian fasilitas lengkap yang kami siapkan untuk mendukung kenyamanan, ketenangan, dan kebutuhan anda menginap.',
      },
      {
        key: 'facilities_subtitle_padang',
        value:
          "Fasilitas penunjang kenyamanan dan ibadah tamu di Hannah Hotel Syari'ah Padang.",
      },
      {
        key: 'footer_about',
        value:
          'Hannah Hotel Syariah dengan Fasilitas terlengkap dikelasnya. Tengah kota. Akses ke tempat Wisata lebih dekat. Kenyamanan anda lebih kami utamakan.',
      },
      {
        key: 'footer_about_padang',
        value:
          "Akomodasi nyaman dan tenang berprinsip Syari'ah di jantung Kota Padang.",
      },
      { key: 'footer_address', value: 'Jl.Ilyas yakup no.24 Painan' },
      {
        key: 'footer_address_padang',
        value:
          'Jl. Andalas No.94, Andalas, Kec. Padang Tim., Kota Padang, Sumatera Barat 25171',
      },
      { key: 'footer_email', value: 'info@hannahhotel.id' },
      { key: 'footer_email_padang', value: '' },
      {
        key: 'footer_links',
        value: JSON.stringify([
          { label: 'Beranda', url: '/' },
          { label: 'Katalog Kamar', url: '/rooms' },
          { label: 'Fasilitas', url: '/facilities' },
        ]),
      },
      { key: 'footer_phone', value: '0811 6617 717' },
      { key: 'footer_phone_padang', value: '0811 6670 024' },
      { key: 'footer_show_newsletter', value: 'false' },
      {
        key: 'galleries_subtitle',
        value:
          "Jelajahi seluruh koleksi foto fasilitas, kamar, dan lingkungan sekitar Hannah Hotel Syari'ah.",
      },
      {
        key: 'galleries_subtitle_padang',
        value:
          "Dokumentasi suasana kamar, lobi, dan mushola di Hannah Hotel Syari'ah Padang.",
      },
      {
        key: 'history_content',
        value:
          'Perjalanan kami dimulai pada sebuah bangunan klasik yang sederhana. Saat itu, pendiri kami menyadari bahwa apa yang paling dirindukan oleh seorang pelancong bukanlah kemewahan yang kaku, melainkan keramahan, kebersihan, dan perhatian terhadap hal-hal kecil. Itulah yang menjadi fondasi utama berdirinya Hannah Hotel.\n\nTahun demi tahun, seiring dengan meningkatnya kepercayaan dari para tamu, kami terus berbenah. Mulai dari penambahan fasilitas modern, ekspansi jumlah kamar, hingga pembaruan desain interior yang memadukan estetika lokal dan kenyamanan kontemporer. Walaupun banyak hal yang telah berubah, satu hal yang tetap sama: komitmen kami untuk memberikan pelayanan dari hati.\n\nSetiap sudut di Hannah Hotel menyimpan cerita, dan setiap tamu adalah bagian penting dari perjalanan panjang tersebut.\n\nHari ini, Hannah Hotel tidak hanya sekadar tempat untuk menginap, melainkan ruang untuk menciptakan memori indah, baik untuk liburan keluarga, perjalanan bisnis, maupun momen-momen istimewa lainnya. Kami berterima kasih kepada Anda yang terus memilih kami sebagai rumah kedua Anda.',
      },
      {
        key: 'history_content_padang',
        value:
          'Perjalanan kami dimulai pada sebuah bangunan klasik yang sederhana. Saat itu, pendiri kami menyadari bahwa apa yang paling dirindukan oleh seorang pelancong bukanlah kemewahan yang kaku, melainkan keramahan, kebersihan, dan perhatian terhadap hal-hal kecil. Itulah yang menjadi fondasi utama berdirinya Hannah Hotel.\n\nTahun demi tahun, seiring dengan meningkatnya kepercayaan dari para tamu, kami terus berbenah. Mulai dari penambahan fasilitas modern, ekspansi jumlah kamar, hingga pembaruan desain interior yang memadukan estetika lokal dan kenyamanan kontemporer. Walaupun banyak hal yang telah berubah, satu hal yang tetap sama: komitmen kami untuk memberikan pelayanan dari hati.\n\nSetiap sudut di Hannah Hotel menyimpan cerita, dan setiap tamu adalah bagian penting dari perjalanan panjang tersebut.\n\nHari ini, Hannah Hotel tidak hanya sekadar tempat untuk menginap, melainkan ruang untuk menciptakan memori indah, baik untuk liburan keluarga, perjalanan bisnis, maupun momen-momen istimewa lainnya. Kami berterima kasih kepada Anda yang terus memilih kami sebagai rumah kedua Anda.',
      },
      {
        key: 'history_quote',
        value:
          '"Berawal dari mimpi kecil untuk menciptakan persinggahan yang hangat layaknya rumah, Hannah Hotel kini telah tumbuh melayani ribuan tamu dengan dedikasi dan cinta."',
      },
      {
        key: 'history_quote_padang',
        value:
          '"Berawal dari mimpi kecil untuk menciptakan persinggahan yang hangat layaknya rumah, Hannah Hotel kini telah tumbuh melayani ribuan tamu dengan dedikasi dan cinta."',
      },
      {
        key: 'history_subtitle',
        value:
          'Mengenal lebih dekat perjalanan Hannah Hotel sejak awal berdiri hingga menjadi pilihan utama untuk pengalaman menginap terbaik Anda.',
      },
      {
        key: 'history_subtitle_padang',
        value:
          'Mengenal lebih dekat perjalanan Hannah Hotel sejak awal berdiri hingga menjadi pilihan utama untuk pengalaman menginap terbaik Anda.',
      },
      { key: 'home_hero_image', value: '/uploads/hero/painan-hero.webp' },
      { key: 'home_hero_image_padang', value: '/uploads/hero/padang-hero.webp' },
      {
        key: 'home_hero_subtitle',
        value:
          'Find a hotel close to the tourist attraction and shopping centers in Painan',
      },
      {
        key: 'home_hero_subtitle_padang',
        value:
          'Harmoni ketenangan dan keramahan Islami di jantung Kota Padang. Ruang istirahat modern yang dirancang untuk kenyamanan keluarga maupun perjalanan bisnis Anda.',
      },
      { key: 'home_hero_title', value: "Hannah Hotel Syari'ah" },
      { key: 'home_hero_title_padang', value: "Hannah Hotel Syari'ah Padang" },
      { key: 'home_review_url_padang', value: '' },
      {
        key: 'home_sections_order',
        value: JSON.stringify([
          'hero',
          'trustbar',
          'rooms',
          'attractions',
          'gallery',
        ]),
      },
      { key: 'home_whatsapp_number_padang', value: '628116670024' },
      {
        key: 'missions_json',
        value: JSON.stringify([
          {
            title: 'Pelayanan Sepenuh Hati',
            desc: 'Memberikan standar layanan tertinggi yang berfokus pada detail dan kepuasan personal tamu.',
            icon: 'Heart',
          },
          {
            title: 'Inovasi Fasilitas',
            desc: 'Terus mengembangkan fasilitas modern yang menunjang kenyamanan tanpa melupakan estetika.',
            icon: 'Star',
          },
          {
            title: 'Integritas & Kepercayaan',
            desc: 'Membangun hubungan jangka panjang dengan tamu melalui layanan yang jujur dan dapat diandalkan.',
            icon: 'ShieldCheck',
          },
          {
            title: 'Kenyamanan Hakiki',
            desc: 'Menciptakan lingkungan yang tenang, bersih, dan ramah layaknya berada di rumah sendiri.',
            icon: 'Smile',
          },
        ]),
      },
      {
        key: 'missions_padang_json',
        value: JSON.stringify([
          {
            title: 'Pelayanan Sepenuh Hati',
            desc: 'Memberikan standar layanan tertinggi yang berfokus pada detail dan kepuasan personal tamu.',
            icon: 'Heart',
          },
          {
            title: 'Inovasi Fasilitas',
            desc: 'Terus mengembangkan fasilitas modern yang menunjang kenyamanan tanpa melupakan estetika.',
            icon: 'Star',
          },
          {
            title: 'Integritas & Kepercayaan',
            desc: 'Membangun hubungan jangka panjang dengan tamu melalui layanan yang jujur dan dapat diandalkan.',
            icon: 'ShieldCheck',
          },
          {
            title: 'Kenyamanan Hakiki',
            desc: 'Menciptakan lingkungan yang tenang, bersih, dan ramah layaknya berada di rumah sendiri.',
            icon: 'Smile',
          },
        ]),
      },
      {
        key: 'package_category_copy_json',
        value: JSON.stringify({
          'Arisan & Gathering': {
            experienceTitle: 'Kehangatan Silaturahmi Tanpa Repot',
            experienceNarrative:
              'Tidak perlu lagi pusing memikirkan katering dan tempat berkumpul. Area jamuan kami dirancang agar setiap anggota arisan maupun keluarga besar dapat berbincang santai, menikmati hidangan prasmanan hangat, dan bersuka cita bersama.',
            experienceHighlights: [
              'Area berkumpul yang nyaman dengan privasi terjaga untuk grup & komunitas',
              'Ragam menu Buffet halal bercita rasa otentik yang disukai semua kalangan',
              'Suasana santai dengan dukungan fasilitas hiburan untuk mencairkan suasana',
            ],
            serviceEyebrow: 'Rekomendasi Jamuan Komunitas',
            serviceTitle:
              'Kapasitas Meja & Pilihan Menu Prasmanan yang Fleksibel',
            serviceBody:
              "Berapa pun jumlah anggota arisan atau rombongan gathering Anda, tim reservasi Hannah Hotel Syari'ah Painan siap mengatur tata meja terbaik dan rekomendasi menu favorit tamu kami.",
          },
        }),
      },
      {
        key: 'rooms_subtitle',
        value:
          "Temukan ruang istirahat yang dirancang untuk ketenangan Anda. Setiap kamar menghadirkan kenyamanan modern dalam suasana yang hangat dan sesuai prinsip Syari'ah.",
      },
      {
        key: 'rooms_subtitle_padang',
        value:
          "Pilihan ruang istirahat bersih dan tenang yang dirancang untuk kenyamanan menginap sesuai prinsip Syari'ah.",
      },
      {
        key: 'tourist_attractions_padang_json',
        value: JSON.stringify([
          'Stasiun Kereta Api Simpang Haru',
          'Masjid Raya Syekh Ahmad Khatib Al-Minangkabawi',
          'Pantai Padang',
          'Museum Adityawarman',
          'Jembatan Siti Nurbaya & Kota Tua',
          'Pantai Air Manis',
        ]),
      },
      {
        key: 'vision_subtitle_padang',
        value:
          'Mendedikasikan diri untuk selalu memberikan layanan perhotelan terbaik dan pengalaman tak terlupakan bagi setiap tamu kami.',
      },
      {
        key: 'vision_text',
        value:
          'Menjadi pionir dalam industri perhotelan yang menghadirkan harmoni sempurna antara kemewahan modern, kehangatan pelayanan lokal, dan komitmen terhadap pariwisata berkelanjutan.',
      },
      {
        key: 'vision_text_padang',
        value:
          'Menjadi pionir dalam industri perhotelan yang menghadirkan harmoni sempurna antara kemewahan modern, kehangatan pelayanan lokal, dan komitmen terhadap pariwisata berkelanjutan.',
      },
    ];

    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const setting of settings) {
        await queryInterface.sequelize.query(
          `INSERT INTO "Settings" (key, value, "createdAt", "updatedAt")
           VALUES (:key, :value, :now, :now)
           ON CONFLICT (key) DO UPDATE
           SET value = EXCLUDED.value, "updatedAt" = EXCLUDED."updatedAt"`,
          {
            replacements: { key: setting.key, value: setting.value, now },
            transaction,
          }
        );
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('Packages', {
      location: 'painan',
      name: [
        'Halfday Meeting',
        'Fullday Meeting',
        'Fullboard Meeting',
        'Birthday Package',
        'Graduation Package',
        'Engagement Package',
        'Hannah Sport Centre (Promo Gym / Visit)',
      ],
    });
  },
};
