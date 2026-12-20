'use strict';

const branches = [
  {
    key: 'tourist_attractions_json',
    area: 'Pesisir Selatan, Sumatera Barat',
    names: [
      'Pantai Carocok',
      'Bukik Langkisau',
      'Pulau Cingkuak',
      'Kawasan Mandeh',
      'Air Terjun Bayang Sani',
      'Jembatan Akar',
    ],
  },
  {
    key: 'tourist_attractions_padang_json',
    area: 'Kota Padang, Sumatera Barat',
    names: [
      'Stasiun Kereta Api Simpang Haru',
      'Masjid Raya Syekh Ahmad Khatib Al-Minangkabawi',
      'Pantai Padang',
      'Museum Adityawarman',
      'Jembatan Siti Nurbaya & Kota Tua',
      'Pantai Air Manis',
    ],
  },
];

function mapsLink(name, area) {
  if (name === 'Masjid Raya Syekh Ahmad Khatib Al-Minangkabawi') {
    return 'https://maps.app.goo.gl/M5zMuHL3VRyxmxoKA';
  }

  const place = name === 'Jembatan Siti Nurbaya & Kota Tua'
    ? 'Jembatan Siti Nurbaya'
    : name;
  const query = encodeURIComponent(`${place}, ${area}`);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

function addMissingLink(item, area) {
  const attraction = typeof item === 'string' ? { name: item } : item;
  if (!attraction || typeof attraction.name !== 'string' || !attraction.name.trim()) {
    return item;
  }
  if (typeof attraction.mapsUrl === 'string' && attraction.mapsUrl.trim()) {
    return item;
  }

  return {
    ...attraction,
    mapsUrl: mapsLink(attraction.name.trim(), area),
  };
}

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const branch of branches) {
        const now = new Date();
        const defaults = JSON.stringify(branch.names.map((name) => addMissingLink(name, branch.area)));
        await queryInterface.sequelize.query(
          `INSERT INTO "Settings" (key, value, "createdAt", "updatedAt")
           VALUES (:key, :value, :now, :now)
           ON CONFLICT (key) DO NOTHING`,
          { replacements: { key: branch.key, value: defaults, now }, transaction },
        );

        const [rows] = await queryInterface.sequelize.query(
          'SELECT value FROM "Settings" WHERE key = :key FOR UPDATE',
          { replacements: { key: branch.key }, transaction },
        );

        const attractions = JSON.parse(rows[0].value);
        if (!Array.isArray(attractions)) {
          throw new Error(`Invalid destination list for ${branch.key}`);
        }

        const updated = attractions.map((item) => addMissingLink(item, branch.area));
        if (JSON.stringify(updated) !== JSON.stringify(attractions)) {
          await queryInterface.bulkUpdate(
            'Settings',
            { value: JSON.stringify(updated), updatedAt: now },
            { key: branch.key },
            { transaction },
          );
        }
      }
    });
  },

  async down() {
    // Destination links may have been edited by admins after seeding.
    // Keep the shared settings rather than deleting or reverting those edits.
  },
};
