/* eslint-disable no-undef, @typescript-eslint/no-require-imports */
'use strict';

/**
 * MarketHub comprehensive demo seed.
 *
 * Run from the repository root:
 *   pnpm --filter @markethub/api seed
 *
 * Before running, place the 2,000 product images in:
 *   <repo-root>/images/image-1.jpg
 *   <repo-root>/images/image-2.jpg
 *   ...
 *   <repo-root>/images/image-2000.jpg
 *
 * Override the image folder with SEED_IMAGES_DIR if needed. Images are paired
 * with the 1,000 seeded products in numeric order (image-1.jpg and
 * image-2.jpg -> product 1, etc.). Every image is validated, uploaded to S3
 * (original + thumbnail/preview variants matching FilesService), and linked to
 * its product through FileAsset + ProductImage.
 *
 * The script uses the owner/migration database URL (MIGRATE_DATABASE_URL,
 * falling back to DATABASE_URL) because it writes platform-wide categories and
 * cross-merchant demo data. It refuses to run when NODE_ENV=production.
 *
 * Optional environment variables:
 *   SEED_IMAGES_DIR    Image folder (default: <repo-root>/images)
 *   SEED_PASSWORD      Demo account password (default below; dev only)
 *   SEED_CONCURRENCY   Image processing workers (default 4, max 16)
 *   SEED_FORCE_UPLOAD  "true"/"1"/"yes" to re-upload existing S3 objects
 *   SEED_DEBUG         "1" to print stack traces on failure
 *
 * All seeded rows use deterministic UUIDs and upserts, so repeated runs do
 * not create duplicate users, merchants, categories, products, variants,
 * images, inventory rows, or stock movements.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const argon2 = require('argon2');
const sharp = require('sharp');
const {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} = require('@aws-sdk/client-s3');
const { PrismaPg } = require('@prisma/adapter-pg');
const { loadConfig, loadEnvFile } = require('@markethub/config');
const { PrismaClient } = require('../dist/generated/prisma/client.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const TOTAL_IMAGES = 2000;
const TOTAL_PRODUCTS = 1000;
const PRODUCTS_PER_MERCHANT = 100;
const MAX_FILE_BYTES = 10_000_000;
const DEFAULT_PASSWORD = 'MarketHubSeed123!';
const ADMIN_EMAIL = 'admin@seed.markethub.local';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
};

const VARIANTS = [
  { name: 'thumbnail', width: 300, height: 300 },
  { name: 'preview', width: 800, height: 800 },
];

const EDITIONS = [
  'Classic',
  'Pro',
  'Lite',
  'Max',
  'Plus',
  'Prime',
  'Essential',
  'Studio',
  'Edge',
  'Select',
];

const MERCHANTS = [
  {
    slug: 'seed-karachi-mart',
    name: 'Karachi Mart',
    description: 'Everyday essentials and trusted local brands from Karachi.',
    commissionBps: 800,
    ownerName: 'Bilal Ahmed',
    ownerEmail: 'owner01@seed.markethub.local',
    phone: '+92-300-0000001',
  },
  {
    slug: 'seed-lahore-bazaar',
    name: 'Lahore Bazaar',
    description: "Fashion, home and lifestyle picks from Lahore's markets.",
    commissionBps: 850,
    ownerName: 'Fatima Noor',
    ownerEmail: 'owner02@seed.markethub.local',
    phone: '+92-300-0000002',
  },
  {
    slug: 'seed-islamabad-living',
    name: 'Islamabad Living',
    description: 'Modern home, kitchen and living essentials.',
    commissionBps: 900,
    ownerName: 'Usman Tariq',
    ownerEmail: 'owner03@seed.markethub.local',
    phone: '+92-300-0000003',
  },
  {
    slug: 'seed-techhub-pk',
    name: 'TechHub PK',
    description: 'Consumer electronics, gadgets and computer accessories.',
    commissionBps: 950,
    ownerName: 'Hina Raza',
    ownerEmail: 'owner04@seed.markethub.local',
    phone: '+92-300-0000004',
  },
  {
    slug: 'seed-style-house',
    name: 'Style House',
    description: 'Clothing, footwear and accessories for the whole family.',
    commissionBps: 1000,
    ownerName: 'Zain Ali',
    ownerEmail: 'owner05@seed.markethub.local',
    phone: '+92-300-0000005',
  },
  {
    slug: 'seed-homecraft',
    name: 'HomeCraft',
    description: 'Furniture, cookware and home improvement favourites.',
    commissionBps: 1050,
    ownerName: 'Sana Iqbal',
    ownerEmail: 'owner06@seed.markethub.local',
    phone: '+92-300-0000006',
  },
  {
    slug: 'seed-beauty-basket',
    name: 'Beauty Basket',
    description: 'Skincare, haircare, fragrances and personal care.',
    commissionBps: 1100,
    ownerName: 'Hamza Sheikh',
    ownerEmail: 'owner07@seed.markethub.local',
    phone: '+92-300-0000007',
  },
  {
    slug: 'seed-sports-arena',
    name: 'Sports Arena',
    description: 'Fitness, outdoor and team sports equipment.',
    commissionBps: 1150,
    ownerName: 'Maria Javed',
    ownerEmail: 'owner08@seed.markethub.local',
    phone: '+92-300-0000008',
  },
  {
    slug: 'seed-book-nook',
    name: 'Book Nook',
    description: 'Books, stationery and creative supplies.',
    commissionBps: 1200,
    ownerName: 'Danish Qureshi',
    ownerEmail: 'owner09@seed.markethub.local',
    phone: '+92-300-0000009',
  },
  {
    slug: 'seed-kids-corner',
    name: 'Kids Corner',
    description: 'Toys, games and learning products for children.',
    commissionBps: 1250,
    ownerName: 'Rabia Malik',
    ownerEmail: 'owner10@seed.markethub.local',
    phone: '+92-300-0000010',
  },
];

const CUSTOMERS = [
  {
    fullName: 'Ayesha Khan',
    email: 'customer01@seed.markethub.local',
    phone: '+92-300-1000001',
    address: {
      label: 'Home',
      line1: 'House 12, Street 4',
      line2: 'Block 6, Clifton',
      city: 'Karachi',
      province: 'Sindh',
      postalCode: '75600',
    },
  },
  {
    fullName: 'Ali Hassan',
    email: 'customer02@seed.markethub.local',
    phone: '+92-300-1000002',
    address: {
      label: 'Home',
      line1: 'Flat 8-B, Gulberg III',
      line2: 'Main Boulevard',
      city: 'Lahore',
      province: 'Punjab',
      postalCode: '54000',
    },
  },
  {
    fullName: 'Sana Yousaf',
    email: 'customer03@seed.markethub.local',
    phone: '+92-300-1000003',
    address: {
      label: 'Home',
      line1: 'House 221, Street 18',
      line2: 'F-11/3',
      city: 'Islamabad',
      province: 'Islamabad Capital Territory',
      postalCode: '44000',
    },
  },
];

const CATEGORY_TREE = [
  {
    name: 'Electronics',
    slug: 'seed-electronics',
    children: [
      {
        name: 'Mobiles & Accessories',
        slug: 'seed-mobiles-accessories',
        products: [
          'Smartphone',
          'Phone Case',
          'Power Bank',
          'Fast Charger',
          'Screen Protector',
          'Wireless Charging Stand',
        ],
      },
      {
        name: 'Laptops & Computers',
        slug: 'seed-laptops-computers',
        products: [
          'Laptop',
          'Wireless Mouse',
          'Mechanical Keyboard',
          'USB-C Hub',
          'Laptop Stand',
          'Portable Monitor',
        ],
      },
      {
        name: 'Audio & Wearables',
        slug: 'seed-audio-wearables',
        products: [
          'Wireless Headphones',
          'Bluetooth Speaker',
          'Smartwatch',
          'True Wireless Earbuds',
          'Fitness Band',
          'Soundbar',
        ],
      },
    ],
  },
  {
    name: 'Fashion',
    slug: 'seed-fashion',
    children: [
      {
        name: "Men's Clothing",
        slug: 'seed-mens-clothing',
        products: [
          'Casual Shirt',
          'Cotton T-Shirt',
          'Denim Jacket',
          'Formal Trousers',
          'Hoodie',
          'Kurta',
        ],
      },
      {
        name: "Women's Clothing",
        slug: 'seed-womens-clothing',
        products: [
          'Lawn Suit',
          'Embroidered Kurta',
          'Maxi Dress',
          'Denim Jeans',
          'Cardigan',
          'Abaya',
        ],
      },
      {
        name: 'Footwear & Bags',
        slug: 'seed-footwear-bags',
        products: [
          'Sneakers',
          'Leather Sandals',
          'Running Shoes',
          'Handbag',
          'Backpack',
          'Laptop Bag',
        ],
      },
    ],
  },
  {
    name: 'Home & Kitchen',
    slug: 'seed-home-kitchen',
    children: [
      {
        name: 'Cookware & Dining',
        slug: 'seed-cookware-dining',
        products: [
          'Non-Stick Fry Pan',
          'Pressure Cooker',
          'Dinner Set',
          'Stainless Steel Pot',
          'Cutlery Set',
          'Tea Kettle',
        ],
      },
      {
        name: 'Furniture & Decor',
        slug: 'seed-furniture-decor',
        products: [
          'Study Desk',
          'Bookshelf',
          'Floor Lamp',
          'Wall Clock',
          'Cushion Set',
          'Coffee Table',
        ],
      },
      {
        name: 'Bedding & Bath',
        slug: 'seed-bedding-bath',
        products: [
          'Cotton Bedsheet Set',
          'Memory Foam Pillow',
          'Bath Towel Set',
          'Quilt',
          'Bath Mat',
          'Curtain Pair',
        ],
      },
    ],
  },
  {
    name: 'Beauty & Personal Care',
    slug: 'seed-beauty-care',
    children: [
      {
        name: 'Skincare',
        slug: 'seed-skincare',
        products: [
          'Face Wash',
          'Moisturizing Cream',
          'Sunscreen Lotion',
          'Vitamin C Serum',
          'Face Mask',
          'Body Lotion',
        ],
      },
      {
        name: 'Haircare',
        slug: 'seed-haircare',
        products: [
          'Shampoo',
          'Conditioner',
          'Hair Oil',
          'Hair Dryer',
          'Styling Brush',
          'Hair Serum',
        ],
      },
      {
        name: 'Fragrances & Grooming',
        slug: 'seed-fragrance-grooming',
        products: [
          'Eau de Parfum',
          'Body Spray',
          'Beard Trimmer',
          'Grooming Kit',
          'Attar Roll-On',
          'Deodorant',
        ],
      },
    ],
  },
  {
    name: 'Sports & Outdoors',
    slug: 'seed-sports-outdoors',
    children: [
      {
        name: 'Fitness Equipment',
        slug: 'seed-fitness-equipment',
        products: [
          'Yoga Mat',
          'Dumbbell Set',
          'Resistance Bands',
          'Skipping Rope',
          'Foam Roller',
          'Kettlebell',
        ],
      },
      {
        name: 'Outdoor Gear',
        slug: 'seed-outdoor-gear',
        products: [
          'Camping Tent',
          'Sleeping Bag',
          'Hiking Backpack',
          'Water Bottle',
          'Trekking Poles',
          'Portable Lantern',
        ],
      },
      {
        name: 'Team Sports',
        slug: 'seed-team-sports',
        products: [
          'Cricket Bat',
          'Football',
          'Badminton Racket',
          'Basketball',
          'Table Tennis Set',
          'Volleyball',
        ],
      },
    ],
  },
  {
    name: 'Books & Stationery',
    slug: 'seed-books-stationery',
    children: [
      {
        name: 'Fiction',
        slug: 'seed-fiction',
        products: [
          'Classic Novel',
          'Mystery Thriller',
          'Science Fiction Anthology',
          'Romance Novel',
          'Short Story Collection',
          'Fantasy Epic',
        ],
      },
      {
        name: 'Non-Fiction',
        slug: 'seed-non-fiction',
        products: [
          'Business Guide',
          'Self-Help Journal',
          'History Book',
          'Cookbook',
          'Biography',
          'Productivity Handbook',
        ],
      },
      {
        name: 'Office Supplies',
        slug: 'seed-office-supplies',
        products: [
          'Notebook Set',
          'Gel Pen Pack',
          'Desk Organizer',
          'Sticky Notes',
          'Document Folder',
          'Planner',
        ],
      },
    ],
  },
  {
    name: 'Toys & Games',
    slug: 'seed-toys-games',
    children: [
      {
        name: 'Educational Toys',
        slug: 'seed-educational-toys',
        products: [
          'Building Blocks Set',
          'STEM Robot Kit',
          'Wooden Puzzle',
          'Alphabet Learning Board',
          'Magnetic Tiles',
          'Science Experiment Kit',
        ],
      },
      {
        name: 'Board Games',
        slug: 'seed-board-games',
        products: [
          'Strategy Board Game',
          'Family Card Game',
          'Chess Set',
          'Ludo Set',
          'Puzzle 1000 Pieces',
          'Trivia Game',
        ],
      },
      {
        name: 'Outdoor Play',
        slug: 'seed-outdoor-play',
        products: [
          'Remote Control Car',
          'Kite',
          'Bubble Machine',
          'Play Tent',
          'Football Set',
          'Frisbee',
        ],
      },
    ],
  },
  {
    name: 'Groceries',
    slug: 'seed-groceries',
    children: [
      {
        name: 'Pantry Staples',
        slug: 'seed-pantry-staples',
        products: [
          'Basmati Rice',
          'Whole Wheat Flour',
          'Cooking Oil',
          'Lentils Mix',
          'Spice Gift Box',
          'Green Tea',
        ],
      },
      {
        name: 'Beverages',
        slug: 'seed-beverages',
        products: [
          'Coffee Beans',
          'Herbal Tea Pack',
          'Fruit Juice Pack',
          'Mineral Water Pack',
          'Energy Drink Pack',
          'Hot Chocolate Mix',
        ],
      },
      {
        name: 'Snacks & Sweets',
        slug: 'seed-snacks-sweets',
        products: [
          'Mixed Nuts Pack',
          'Chocolate Gift Box',
          'Traditional Sweets',
          'Potato Chips Pack',
          'Dates Pack',
          'Dry Fruit Box',
        ],
      },
    ],
  },
  {
    name: 'Automotive',
    slug: 'seed-automotive',
    children: [
      {
        name: 'Car Accessories',
        slug: 'seed-car-accessories',
        products: [
          'Phone Mount',
          'Seat Cover Set',
          'Car Floor Mats',
          'Dashboard Camera',
          'Steering Wheel Cover',
          'Car Vacuum Cleaner',
        ],
      },
      {
        name: 'Motorbike Parts',
        slug: 'seed-motorbike-parts',
        products: [
          'Motorcycle Helmet',
          'Riding Gloves',
          'Chain Lube',
          'Side Mirrors',
          'Phone Holder',
          'Motorbike Cover',
        ],
      },
      {
        name: 'Car Care',
        slug: 'seed-car-care',
        products: [
          'Car Shampoo',
          'Microfiber Cloth Set',
          'Tyre Polish',
          'Dashboard Cleaner',
          'Wax Polish',
          'Glass Cleaner',
        ],
      },
    ],
  },
  {
    name: 'Health & Wellness',
    slug: 'seed-health-wellness',
    children: [
      {
        name: 'Supplements',
        slug: 'seed-supplements',
        products: [
          'Multivitamin Tablets',
          'Vitamin D Capsules',
          'Omega-3 Capsules',
          'Protein Powder',
          'Iron Supplement',
          'Electrolyte Sachets',
        ],
      },
      {
        name: 'Medical Devices',
        slug: 'seed-medical-devices',
        products: [
          'Digital Thermometer',
          'Blood Pressure Monitor',
          'Pulse Oximeter',
          'Glucometer Kit',
          'Digital Weighing Scale',
          'Nebulizer',
        ],
      },
      {
        name: 'Personal Wellness',
        slug: 'seed-personal-wellness',
        products: [
          'Massage Gun',
          'Hot Water Bottle',
          'Posture Corrector',
          'Foot Massager',
          'Sleep Mask',
          'Heating Pad',
        ],
      },
    ],
  },
  {
    name: 'Jewelry & Accessories',
    slug: 'seed-jewelry-accessories',
    children: [
      {
        name: 'Watches',
        slug: 'seed-watches',
        products: [
          'Analog Wrist Watch',
          'Digital Sports Watch',
          'Chronograph Watch',
          'Smart Fitness Watch',
          'Classic Dress Watch',
          'Kids Watch',
        ],
      },
      {
        name: 'Bags & Wallets',
        slug: 'seed-bags-wallets',
        products: [
          'Leather Wallet',
          'Tote Bag',
          'Travel Duffel',
          'Crossbody Bag',
          'Card Holder',
          'Toiletry Bag',
        ],
      },
      {
        name: 'Fashion Jewelry',
        slug: 'seed-fashion-jewelry',
        products: [
          'Beaded Necklace',
          'Statement Earrings',
          'Bangles Set',
          'Cufflinks',
          'Ring Set',
          'Anklet',
        ],
      },
    ],
  },
  {
    name: 'Office & Computers',
    slug: 'seed-office-computers',
    children: [
      {
        name: 'Printing & Scanning',
        slug: 'seed-printing-scanning',
        products: [
          'Inkjet Printer',
          'Laser Printer',
          'Flatbed Scanner',
          'Label Printer',
          'Ink Cartridge Pack',
          'Toner Cartridge',
        ],
      },
      {
        name: 'Networking',
        slug: 'seed-networking',
        products: [
          'Wi-Fi Router',
          'Mesh Wi-Fi System',
          'Network Switch',
          'Range Extender',
          'Ethernet Cable Pack',
          'Modem',
        ],
      },
      {
        name: 'Computer Accessories',
        slug: 'seed-computer-accessories',
        products: [
          'SSD Drive',
          'External Hard Drive',
          'Flash Drive',
          'Webcam',
          'Monitor Arm',
          'Laptop Cooling Pad',
        ],
      },
    ],
  },
];

function deterministicUuid(key) {
  const chars = crypto
    .createHash('sha256')
    .update(`markethub-seed:v1:${key}`)
    .digest('hex')
    .slice(0, 32)
    .split('');
  chars[12] = '7';
  chars[16] = ((Number.parseInt(chars[16], 16) & 0x3) | 0x8).toString(16);
  const value = chars.join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20, 32)}`;
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function discoverImages(imagesDir) {
  let stat;
  try {
    stat = fs.statSync(imagesDir);
  } catch (error) {
    throw new Error(
      `Images folder not found: ${imagesDir}. Create it and place image-1.jpg through image-${TOTAL_IMAGES}.jpg inside it.`,
      { cause: error },
    );
  }
  if (!stat.isDirectory()) {
    throw new Error(`Images path is not a directory: ${imagesDir}`);
  }

  const byNumber = new Map();
  const unexpected = [];
  const entries = fs.readdirSync(imagesDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const match = /^image-(\d+)\.jpg$/i.exec(entry.name);
    if (!match) {
      if (/^image-/i.test(entry.name)) unexpected.push(entry.name);
      continue;
    }
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number) || number < 1 || number > TOTAL_IMAGES) {
      unexpected.push(entry.name);
      continue;
    }
    if (byNumber.has(number)) {
      throw new Error(
        `Duplicate image number ${number} in ${imagesDir}: "${byNumber.get(number)}" and "${entry.name}"`,
      );
    }
    byNumber.set(number, entry.name);
  }

  if (unexpected.length > 0) {
    const shown = unexpected.slice(0, 10).join(', ');
    const extra =
      unexpected.length > 10 ? ` (+${unexpected.length - 10} more)` : '';
    throw new Error(
      `Unexpected image filename(s) in ${imagesDir}: ${shown}${extra}. Expected only image-1.jpg through image-${TOTAL_IMAGES}.jpg.`,
    );
  }

  const missing = [];
  for (let number = 1; number <= TOTAL_IMAGES; number += 1) {
    if (!byNumber.has(number)) missing.push(number);
  }
  if (missing.length > 0) {
    const shown = missing
      .slice(0, 25)
      .map((number) => `image-${number}.jpg`)
      .join(', ');
    const extra =
      missing.length > 25 ? ` (+${missing.length - 25} more)` : '';
    throw new Error(
      `Found ${byNumber.size}/${TOTAL_IMAGES} images in ${imagesDir}. Missing: ${shown}${extra}.`,
    );
  }

  return Array.from({ length: TOTAL_IMAGES }, (_, index) => {
    const number = index + 1;
    const fileName = byNumber.get(number);
    return {
      number,
      fileName,
      filePath: path.join(imagesDir, fileName),
    };
  });
}

function isExecutableBuffer(buffer) {
  const hex2 =
    buffer.length >= 2 ? buffer.subarray(0, 2).toString('hex') : '';
  const hex4 =
    buffer.length >= 4 ? buffer.subarray(0, 4).toString('hex') : '';
  return (
    hex2 === '4d5a' ||
    hex4 === '7f454c46' ||
    hex4 === 'cafebabe' ||
    hex4 === 'feedface'
  );
}

function detectImageType(buffer, fileName) {
  if (isExecutableBuffer(buffer)) {
    throw new Error(`${fileName}: executable file types are not allowed`);
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buffer.length >= 4 &&
    buffer.subarray(0, 4).toString('ascii') === 'GIF8'
  ) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  const head = buffer
    .subarray(0, Math.min(buffer.length, 64))
    .toString('utf8');
  if (
    /^\s*<\s*svg\b/i.test(head) ||
    head.trimStart().startsWith('<?xml')
  ) {
    return { ext: 'svg', mime: 'image/svg+xml' };
  }
  throw new Error(
    `${fileName}: unsupported image format; allowed types are JPEG, PNG, GIF, WebP and SVG`,
  );
}

function describeAwsError(error) {
  const name = error && error.name ? error.name : 'Error';
  const status =
    error && error.$metadata && error.$metadata.httpStatusCode
      ? ` HTTP ${error.$metadata.httpStatusCode}`
      : '';
  const message = error && error.message ? `: ${error.message}` : '';
  return `${name}${status}${message}`;
}

async function ensureBucket(ctx) {
  try {
    await ctx.s3.send(new HeadBucketCommand({ Bucket: ctx.bucket }));
    return;
  } catch (error) {
    const status = error && error.$metadata ? error.$metadata.httpStatusCode : undefined;
    const missing =
      status === 404 ||
      (error && (error.name === 'NotFound' || error.name === 'NoSuchBucket'));
    if (!missing) {
      throw new Error(
        `Cannot access S3 bucket "${ctx.bucket}" at ${ctx.config.S3_ENDPOINT}: ${describeAwsError(error)}`,
        { cause: error },
      );
    }
  }

  try {
    await ctx.s3.send(new CreateBucketCommand({ Bucket: ctx.bucket }));
    console.log(`[seed] Created S3 bucket "${ctx.bucket}".`);
  } catch (error) {
    throw new Error(
      `Cannot create missing S3 bucket "${ctx.bucket}" at ${ctx.config.S3_ENDPOINT}: ${describeAwsError(error)}. Is the storage service running with matching S3 credentials?`,
      { cause: error },
    );
  }
}

async function objectExists(ctx, objectKey) {
  try {
    await ctx.s3.send(
      new HeadObjectCommand({ Bucket: ctx.bucket, Key: objectKey }),
    );
    return true;
  } catch (error) {
    const status = error && error.$metadata ? error.$metadata.httpStatusCode : undefined;
    if (
      status === 404 ||
      (error && (error.name === 'NotFound' || error.name === 'NoSuchKey'))
    ) {
      return false;
    }
    throw new Error(
      `Storage HEAD failed for "${objectKey}": ${describeAwsError(error)}`,
      { cause: error },
    );
  }
}

async function uploadObjectIfNeeded(ctx, object) {
  if (!ctx.forceUpload && (await objectExists(ctx, object.objectKey))) {
    ctx.uploadStats.skipped += 1;
    return;
  }
  try {
    await ctx.s3.send(
      new PutObjectCommand({
        Bucket: ctx.bucket,
        Key: object.objectKey,
        Body: object.body,
        ContentType: object.contentType,
      }),
    );
    ctx.uploadStats.uploaded += 1;
  } catch (error) {
    throw new Error(
      `Storage upload failed for "${object.objectKey}": ${describeAwsError(error)}`,
      { cause: error },
    );
  }
}

async function seedOneImage(ctx, image, product) {
  const buffer = await fs.promises.readFile(image.filePath);
  if (buffer.length <= 0 || buffer.length > MAX_FILE_BYTES) {
    throw new Error(
      `${image.fileName}: file size must be between 1 and ${MAX_FILE_BYTES} bytes (got ${buffer.length})`,
    );
  }

  const type = detectImageType(buffer, image.fileName);
  const fileId = deterministicUuid(`file-asset:${image.number}`);
  const originalKey = `seed/uploads/${product.merchantId}/${fileId}/image-${image.number}.${type.ext}`;
  const uploads = [
    { objectKey: originalKey, body: buffer, contentType: type.mime },
  ];
  const variants = {};

  if (type.ext !== 'svg') {
    for (const variant of VARIANTS) {
      let variantBuffer;
      let metadata;
      try {
        variantBuffer = await sharp(buffer)
          .resize(variant.width, variant.height, {
            fit: 'inside',
            withoutEnlargement: true,
          })
          .toBuffer();
        metadata = await sharp(variantBuffer).metadata();
      } catch (error) {
        throw new Error(
          `${image.fileName}: could not decode image or generate ${variant.name} variant (${error.message})`,
          { cause: error },
        );
      }
      const variantExt = type.ext === 'jpg' ? 'jpg' : type.ext;
      const objectKey = `variants/${product.merchantId}/${fileId}/${variant.name}.${variantExt}`;
      const contentType = `image/${variantExt === 'jpg' ? 'jpeg' : variantExt}`;
      uploads.push({
        objectKey,
        body: variantBuffer,
        contentType,
      });
      variants[variant.name] = {
        objectKey,
        contentType,
        sizeBytes: variantBuffer.length,
        width: metadata.width ?? variant.width,
        height: metadata.height ?? variant.height,
      };
    }
  }

  for (const object of uploads) {
    await uploadObjectIfNeeded(ctx, object);
  }

  const fileData = {
    merchantId: product.merchantId,
    bucket: ctx.bucket,
    objectKey: originalKey,
    contentType: type.mime,
    sizeBytes: buffer.length,
    status: 'VALIDATED',
    variants,
    createdBy: product.ownerId,
  };
  await ctx.prisma.fileAsset.upsert({
    where: { id: fileId },
    create: { id: fileId, ...fileData },
    update: fileData,
  });

  const imageId = deterministicUuid(`product-image:${image.number}`);
  const position = (image.number - 1) % 2;
  const imageData = {
    productId: product.id,
    merchantId: product.merchantId,
    fileId,
    position,
    altText: `${product.title} - image ${position + 1}`,
  };
  await ctx.prisma.productImage.upsert({
    where: { id: imageId },
    create: { id: imageId, ...imageData },
    update: imageData,
  });
}

async function upsertUser(prisma, user, passwordHash) {
  const userData = {
    fullName: user.fullName,
    passwordHash,
    phone: user.phone ?? null,
    platformRole: user.platformRole ?? 'CUSTOMER',
    emailVerifiedAt: new Date(),
    status: 'ACTIVE',
  };
  return prisma.user.upsert({
    where: { email: user.email },
    create: {
      id: deterministicUuid(`user:${user.email}`),
      email: user.email,
      ...userData,
    },
    update: userData,
  });
}

async function createManyChunked(delegate, rows, chunkSize = 500) {
  for (let index = 0; index < rows.length; index += chunkSize) {
    await delegate.createMany({
      data: rows.slice(index, index + chunkSize),
      skipDuplicates: true,
    });
  }
}

async function seedAccounts(prisma, passwordHash) {
  const admin = await upsertUser(
    prisma,
    {
      email: ADMIN_EMAIL,
      fullName: 'MarketHub Seed Admin',
      phone: '+92-300-0000000',
      platformRole: 'ADMIN',
    },
    passwordHash,
  );

  const owners = [];
  for (const merchant of MERCHANTS) {
    owners.push(
      await upsertUser(
        prisma,
        {
          email: merchant.ownerEmail,
          fullName: merchant.ownerName,
          phone: merchant.phone,
          platformRole: 'CUSTOMER',
        },
        passwordHash,
      ),
    );
  }

  const customers = [];
  for (let index = 0; index < CUSTOMERS.length; index += 1) {
    const customer = CUSTOMERS[index];
    const user = await upsertUser(
      prisma,
      {
        email: customer.email,
        fullName: customer.fullName,
        phone: customer.phone,
        platformRole: 'CUSTOMER',
      },
      passwordHash,
    );
    customers.push(user);

    const addressId = deterministicUuid(`address:${customer.email}:home`);
    const addressData = {
      userId: user.id,
      label: customer.address.label,
      recipientName: customer.fullName,
      phone: customer.phone,
      line1: customer.address.line1,
      line2: customer.address.line2 ?? null,
      city: customer.address.city,
      province: customer.address.province,
      postalCode: customer.address.postalCode ?? null,
      country: 'PK',
      isDefault: true,
    };
    await prisma.address.upsert({
      where: { id: addressId },
      create: { id: addressId, ...addressData },
      update: addressData,
    });
  }

  return { admin, owners, customers };
}

async function seedMerchants(prisma, admin, owners) {
  const now = new Date();
  const merchants = [];
  for (let index = 0; index < MERCHANTS.length; index += 1) {
    const definition = MERCHANTS[index];
    const owner = owners[index];
    const contactEmail = `merchant${String(index + 1).padStart(2, '0')}@seed.markethub.local`;
    const merchantData = {
      name: definition.name,
      description: definition.description,
      status: 'APPROVED',
      commissionBps: definition.commissionBps,
      contactEmail,
      contactPhone: definition.phone,
      reviewedBy: admin.id,
      reviewedAt: now,
      rejectionReason: null,
    };
    const merchant = await prisma.merchant.upsert({
      where: { slug: definition.slug },
      create: {
        id: deterministicUuid(`merchant:${definition.slug}`),
        slug: definition.slug,
        ...merchantData,
      },
      update: merchantData,
    });

    const memberId = deterministicUuid(
      `merchant-member:${merchant.id}:${owner.id}`,
    );
    await prisma.merchantMember.upsert({
      where: {
        merchantId_userId: { merchantId: merchant.id, userId: owner.id },
      },
      create: {
        id: memberId,
        merchantId: merchant.id,
        userId: owner.id,
        role: 'OWNER',
      },
      update: { role: 'OWNER' },
    });

    merchants.push({
      definition,
      record: merchant,
      owner,
    });
  }
  return merchants;
}

async function seedCategories(prisma) {
  const children = [];
  for (let rootIndex = 0; rootIndex < CATEGORY_TREE.length; rootIndex += 1) {
    const rootDefinition = CATEGORY_TREE[rootIndex];
    const rootData = {
      name: rootDefinition.name,
      position: rootIndex,
      parentId: null,
      archivedAt: null,
    };
    const root = await prisma.category.upsert({
      where: { slug: rootDefinition.slug },
      create: {
        id: deterministicUuid(`category:${rootDefinition.slug}`),
        slug: rootDefinition.slug,
        ...rootData,
      },
      update: rootData,
    });

    for (
      let childIndex = 0;
      childIndex < rootDefinition.children.length;
      childIndex += 1
    ) {
      const childDefinition = rootDefinition.children[childIndex];
      const childData = {
        name: childDefinition.name,
        position: childIndex,
        parentId: root.id,
        archivedAt: null,
      };
      const child = await prisma.category.upsert({
        where: { slug: childDefinition.slug },
        create: {
          id: deterministicUuid(`category:${childDefinition.slug}`),
          slug: childDefinition.slug,
          ...childData,
        },
        update: childData,
      });
      children.push({
        definition: childDefinition,
        record: child,
        root: rootDefinition,
      });
    }
  }
  return children;
}

async function seedProducts(prisma, merchants, categories) {
  const products = [];
  for (let merchantIndex = 0; merchantIndex < merchants.length; merchantIndex += 1) {
    const { definition: merchantDefinition, record: merchant, owner } = merchants[merchantIndex];

    for (let localIndex = 1; localIndex <= PRODUCTS_PER_MERCHANT; localIndex += 1) {
      const globalIndex =
        merchantIndex * PRODUCTS_PER_MERCHANT + (localIndex - 1);
      const category = categories[globalIndex % categories.length];
      const productName =
        category.definition.products[
          Math.floor(globalIndex / categories.length) %
            category.definition.products.length
        ];
      const edition = EDITIONS[(globalIndex + localIndex) % EDITIONS.length];
      const title = `${productName} ${edition} ${String(localIndex).padStart(2, '0')}`;
      const slug = `seed-${slugify(productName)}-${edition.toLowerCase()}-${String(localIndex).padStart(3, '0')}`;
      const description = `${title} - ${productName} in the ${category.definition.name} range, sold by ${merchantDefinition.name}. Seeded demo catalog item.`;
      const attributes = {
        seed: true,
        brand: merchantDefinition.name,
        category: category.root.name,
        subcategory: category.definition.name,
        edition,
      };

      const productData = {
        categoryId: category.record.id,
        title,
        description,
        status: 'ACTIVE',
        attributes,
        searchVersion: 1,
      };
      const product = await prisma.product.upsert({
        where: { merchantId_slug: { merchantId: merchant.id, slug } },
        create: {
          id: deterministicUuid(`product:${merchant.id}:${slug}`),
          merchantId: merchant.id,
          slug,
          ...productData,
        },
        update: productData,
      });

      const baseRupees = 500 + ((globalIndex * 137) % 24500);
      const premiumRupees = baseRupees + Math.ceil(baseRupees / 4);
      const onSale = globalIndex % 4 === 0;
      const variantDefinitions = [
        {
          number: 1,
          edition: 'Standard',
          priceMinor: BigInt(baseRupees) * 100n,
          compareAtMinor: onSale
            ? BigInt(baseRupees + Math.ceil(baseRupees / 5)) * 100n
            : null,
          weightGrams: 250 + ((globalIndex * 17) % 4750),
        },
        {
          number: 2,
          edition: 'Premium',
          priceMinor: BigInt(premiumRupees) * 100n,
          compareAtMinor: onSale
            ? BigInt(premiumRupees + Math.ceil(premiumRupees / 5)) * 100n
            : null,
          weightGrams: 450 + ((globalIndex * 17) % 4750),
        },
      ];

      const variants = [];
      for (const variantDefinition of variantDefinitions) {
        const sku = `SEED-M${String(merchantIndex + 1).padStart(2, '0')}-P${String(localIndex).padStart(3, '0')}-V${variantDefinition.number}`;
        const variantData = {
          options: { edition: variantDefinition.edition },
          priceMinor: variantDefinition.priceMinor,
          compareAtMinor: variantDefinition.compareAtMinor,
          currency: 'PKR',
          weightGrams: variantDefinition.weightGrams,
          isActive: true,
        };
        const variant = await prisma.productVariant.upsert({
          where: { merchantId_sku: { merchantId: merchant.id, sku } },
          create: {
            id: deterministicUuid(`variant:${merchant.id}:${sku}`),
            productId: product.id,
            merchantId: merchant.id,
            sku,
            ...variantData,
          },
          update: { productId: product.id, ...variantData },
        });
        variants.push({ record: variant, sku, number: variantDefinition.number });
      }

      products.push({
        id: product.id,
        title,
        slug,
        merchantId: merchant.id,
        ownerId: owner.id,
        globalIndex,
        variants,
      });
    }

    console.log(
      `[seed] Products: ${(merchantIndex + 1) * PRODUCTS_PER_MERCHANT}/${TOTAL_PRODUCTS} (${merchantDefinition.name})`,
    );
  }

  const inventoryRows = [];
  const movementRows = [];
  for (const product of products) {
    for (const variant of product.variants) {
      const onHand = 10 + ((product.globalIndex * 7 + variant.number * 13) % 90);
      inventoryRows.push({
        variantId: variant.record.id,
        merchantId: product.merchantId,
        onHand,
        reserved: 0,
        lowStockThreshold: 5,
        version: 1,
      });
      movementRows.push({
        id: deterministicUuid(
          `stock-movement:${product.merchantId}:${variant.sku}:initial`,
        ),
        variantId: variant.record.id,
        merchantId: product.merchantId,
        delta: onHand,
        reason: 'RECEIVE',
        refType: 'SEED',
        refId: null,
        actorId: product.ownerId,
      });
    }
  }

  await createManyChunked(prisma.inventoryItem, inventoryRows);
  await createManyChunked(prisma.stockMovement, movementRows);
  return products;
}

async function seedImages(ctx, images, products) {
  let nextIndex = 0;
  let completed = 0;
  const startedAt = Date.now();

  async function worker() {
    while (nextIndex < images.length) {
      const index = nextIndex;
      nextIndex += 1;
      const image = images[index];
      const product = products[Math.floor((image.number - 1) / 2)];
      if (!product) {
        throw new Error(`No seeded product mapped to ${image.fileName}`);
      }
      await seedOneImage(ctx, image, product);
      completed += 1;
      if (completed % 100 === 0 || completed === images.length) {
        const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
        console.log(
          `[seed] Images: ${completed}/${images.length} (${elapsedSeconds}s)`,
        );
      }
    }
  }

  const workerCount = Math.min(ctx.concurrency, images.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

async function main() {
  loadEnvFile(REPO_ROOT);
  const config = loadConfig(process.env);

  if (config.NODE_ENV === 'production') {
    throw new Error('Refusing to run the demo seed with NODE_ENV=production');
  }

  const datasourceUrl =
    config.MIGRATE_DATABASE_URL ?? config.DATABASE_URL;
  if (!datasourceUrl) {
    throw new Error(
      'Set MIGRATE_DATABASE_URL (owner role) or DATABASE_URL in .env before running the seed',
    );
  }

  const imagesDir = process.env.SEED_IMAGES_DIR
    ? path.resolve(process.env.SEED_IMAGES_DIR)
    : path.join(REPO_ROOT, 'images');
  const images = discoverImages(imagesDir);
  console.log(
    `[seed] Images folder: ${imagesDir} (${images.length} files: image-1.jpg..image-${TOTAL_IMAGES}.jpg)`,
  );

  const parsedConcurrency = Number.parseInt(
    process.env.SEED_CONCURRENCY ?? '4',
    10,
  );
  const concurrency = Math.max(
    1,
    Math.min(16, Number.isFinite(parsedConcurrency) ? parsedConcurrency : 4),
  );
  const forceUpload = ['1', 'true', 'yes'].includes(
    String(process.env.SEED_FORCE_UPLOAD ?? '').toLowerCase(),
  );
  const seedPassword = process.env.SEED_PASSWORD || DEFAULT_PASSWORD;

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: datasourceUrl }),
  });
  const s3 = new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY,
      secretAccessKey: config.S3_SECRET_KEY,
    },
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
  });

  try {
    await prisma.$connect();
    const ctx = {
      prisma,
      s3,
      config,
      bucket: config.S3_BUCKET,
      concurrency,
      forceUpload,
      uploadStats: { uploaded: 0, skipped: 0 },
    };

    await ensureBucket(ctx);
    console.log(`[seed] Storage bucket ready: ${ctx.bucket}`);

    console.log('[seed] Seeding accounts, addresses, merchants and categories...');
    const passwordHash = await argon2.hash(seedPassword, ARGON2_OPTIONS);
    const accounts = await seedAccounts(prisma, passwordHash);
    const merchants = await seedMerchants(
      prisma,
      accounts.admin,
      accounts.owners,
    );
    const categories = await seedCategories(prisma);

    console.log('[seed] Seeding products, variants, inventory and stock movements...');
    const products = await seedProducts(prisma, merchants, categories);

    console.log('[seed] Seeding product images...');
    await seedImages(ctx, images, products);

    const totals = await Promise.all([
      prisma.user.count(),
      prisma.merchant.count(),
      prisma.category.count(),
      prisma.product.count(),
      prisma.productVariant.count(),
      prisma.inventoryItem.count(),
      prisma.fileAsset.count(),
      prisma.productImage.count(),
    ]);
    console.log(
      `[seed] Storage objects uploaded: ${ctx.uploadStats.uploaded}, already present and skipped: ${ctx.uploadStats.skipped}`,
    );
    console.log(
      `[seed] Seed complete. Database totals: users=${totals[0]}, merchants=${totals[1]}, categories=${totals[2]}, products=${totals[3]}, variants=${totals[4]}, inventory=${totals[5]}, files=${totals[6]}, images=${totals[7]}`,
    );
    console.log(
      `[seed] Demo accounts: admin=${ADMIN_EMAIL}, owner=${MERCHANTS[0].ownerEmail}, customer=${CUSTOMERS[0].email} (password: SEED_PASSWORD env or the default documented in prisma/seed.cjs)`,
    );
  } finally {
    try {
      await prisma.$disconnect();
    } catch (error) {
      console.error(
        `[seed] Failed to disconnect Prisma cleanly: ${error && error.message ? error.message : error}`,
      );
    }
    s3.destroy();
  }
}

main().catch((error) => {
  console.error(
    `[seed] Failed: ${error && error.message ? error.message : error}`,
  );
  if (process.env.SEED_DEBUG === '1' && error && error.stack) {
    console.error(error.stack);
  }
  process.exitCode = 1;
});
