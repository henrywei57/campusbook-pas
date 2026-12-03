// PAS space inventory for CampusBook.
//
// SOURCE: the two PAS floor-plan PDFs supplied for the project
//   04112018_L10.pdf (Floor 1) and 04112018_L20.pdf (Floor 2).
// Every `label`, `code` and `floor` below was read from those plans, keeping the
// plan's own spelling (e.g. "Muti-Interactive Rm.", "Science Equiptment Room").
//
// What this file does NOT claim:
//   - capacity: null means UNKNOWN. Do not fill it in until it is confirmed.
//   - requestable: true is a PROTOTYPE ASSUMPTION. It must be confirmed with the
//     teacher, and must match the `spaces` table in Supabase (run
//     `node scripts/build-seed.mjs` after editing this file).
//   - `box` is an approximate rectangle traced from the plan for the simplified
//     map (plan image coordinates, 1290 x 911). It is not a survey.
//   - `category` is our grouping based on the label, not a school category.
//
// Utility spaces (bathrooms, engine rooms, mop rooms, corridors, balconies,
// the atrium void, Control Rm. 102M and Recycling Rm. 102S) are left out on
// purpose: nobody needs to find or book them through this app.

export const PLAN_SOURCE = {
  floor1: '04112018_L10.pdf',
  floor2: '04112018_L20.pdf',
};

export const CATEGORIES = {
  meeting: 'Meeting room',
  library: 'Library / media',
  arts: 'Arts',
  lab: 'Lab',
  classroom: 'Classroom',
  open: 'Open area',
  office: 'Office / service',
  other: 'Other',
};

// Issues found while reading the plans. Shown in the app wherever relevant.
const DUPLICATE_CODE =
  'On the Floor 2 plan this classroom carries a 1xx code that also appears on Floor 1. ' +
  'The code may be a drafting error — check the door sign before relying on it.';
const ODD_CODE =
  'The plan shows code 342C on Floor 2, which breaks the 2xx pattern. Check the door sign.';

const s = (floor, code, label, category, box, extra = {}) => ({
  id: `F${floor}-${code}`,
  floor,
  code,
  zone: code.slice(-1),
  label,
  category,
  box,
  requestable: false,
  capacity: null,
  near: '',
  issue: '',
  ...extra,
});

export const SPACES = [
  // ───────────── Floor 1 (04112018_L10.pdf) ─────────────
  s(1, '161M', 'Reception', 'office', [40, 118, 128, 280]),
  s(1, '160M', 'Main Lobby', 'open', [42, 400, 124, 212]),
  s(1, '101M', 'Media Center', 'library', [50, 614, 146, 212], {
    requestable: true,
    near: 'Corner room next to the Main Lobby (160M). Enter from the lobby side.',
  }),
  s(1, '101S', 'Cafeteria', 'open', [257, 172, 286, 228]),
  s(1, '103A', 'Muti-Interactive Rm.', 'arts', [640, 84, 177, 97], {
    requestable: true,
    near: 'Arts block. Double doors at the end of the passage between Music Rm. (102A) and Dance Rm. (104A).',
  }),
  s(1, '102A', 'Music Rm.', 'arts', [640, 181, 70, 155]),
  s(1, '101A', 'Drum Rm.', 'arts', [660, 336, 34, 64]),
  s(1, '104A', 'Dance Rm.', 'arts', [741, 181, 76, 155]),
  s(1, '105A', 'Practice Rm.', 'arts', [758, 336, 59, 64], {
    requestable: true,
    near: 'Arts block, directly below Dance Rm. (104A).',
  }),
  s(1, '105E', 'Classroom', 'classroom', [909, 134, 93, 77]),
  s(1, '106E', 'Classroom', 'classroom', [1002, 112, 66, 111]),
  s(1, '107E', 'Classroom', 'classroom', [1126, 114, 66, 89]),
  s(1, '104E', 'Classroom', 'classroom', [879, 212, 105, 64]),
  s(1, '103E', 'Classroom', 'classroom', [879, 276, 105, 61]),
  s(1, '102E', 'Classroom', 'classroom', [913, 337, 71, 63]),
  s(1, '101E', 'Clinic', 'office', [984, 357, 66, 43]),
  s(1, '160E', 'Mutipurpose Area', 'open', [984, 223, 144, 114]),
  s(1, '108E', 'Classroom', 'classroom', [1128, 241, 97, 55]),
  s(1, '109E', 'Classroom', 'classroom', [1128, 296, 97, 41]),
  s(1, '110E', 'ES Office', 'office', [1097, 337, 98, 63]),
  // Classroom wing, row beside the open hall
  s(1, '101C', 'Classroom', 'classroom', [350, 577, 96, 106]),
  s(1, '102C', 'Classroom', 'classroom', [446, 577, 97, 106]),
  s(1, '103C', 'Classroom', 'classroom', [630, 577, 95, 106]),
  s(1, '104C', 'Classroom', 'classroom', [725, 577, 97, 106]),
  s(1, '105C', 'Classroom', 'classroom', [909, 577, 95, 106]),
  s(1, '106C', 'Classroom', 'classroom', [1004, 577, 96, 106]),
  // Classroom wing, outer row (across corridor 157A)
  s(1, '120C', 'Classroom', 'classroom', [257, 711, 64, 97]),
  s(1, '119C', 'Classroom', 'classroom', [321, 711, 62, 97]),
  s(1, '118C', 'Classroom', 'classroom', [383, 711, 63, 97]),
  s(1, '117C', 'Classroom', 'classroom', [446, 711, 61, 97]),
  s(1, '116C', 'Classroom', 'classroom', [507, 711, 98, 97]),
  s(1, '115C', 'Classroom', 'classroom', [631, 711, 64, 97]),
  s(1, '114C', 'Classroom', 'classroom', [695, 711, 62, 97]),
  s(1, '113C', 'Classroom', 'classroom', [757, 711, 63, 97]),
  s(1, '112C', 'Classroom', 'classroom', [858, 711, 85, 97]),
  s(1, '111C', 'Classroom', 'classroom', [943, 711, 62, 97]),
  s(1, '110C', 'Classroom', 'classroom', [1005, 711, 62, 97]),
  s(1, '109C', 'Classroom', 'classroom', [1067, 711, 63, 97]),
  s(1, '108C', 'Classroom', 'classroom', [1130, 711, 63, 97]),

  // ───────────── Floor 2 (04112018_L20.pdf) ─────────────
  s(2, '206M', "Head of School's Office", 'office', [43, 128, 126, 124]),
  s(2, '205M', 'Administration Office', 'office', [43, 252, 126, 193]),
  s(2, '204M', 'Meeting Room 3', 'meeting', [43, 445, 60, 61], {
    requestable: true,
    near: 'Admin block, beside Meeting Room 2 (203M) and next to the stairs.',
  }),
  s(2, '203M', 'Meeting Room 2', 'meeting', [103, 445, 34, 61], {
    requestable: true,
    near: 'Admin block, between Meeting Room 3 (204M) and the stairs.',
  }),
  s(2, '202M', 'Meeting Room 1', 'meeting', [43, 506, 94, 97], {
    requestable: true,
    near: 'Admin block, next to the stairs. Faculty Office (201M) is on the other side.',
  }),
  s(2, '201M', 'Faculty Office', 'office', [43, 603, 158, 243]),
  s(2, '203S', 'Lab', 'lab', [261, 152, 97, 100]),
  s(2, '204S', 'Lab', 'lab', [358, 152, 97, 70]),
  s(2, '205S', 'Lab', 'lab', [455, 152, 99, 100]),
  s(2, '202S', 'Computer Lab', 'lab', [261, 252, 117, 95], {
    requestable: true,
    near: 'Science block, between Lab (203S) and Book Room (201S).',
  }),
  s(2, '201S', 'Book Room', 'office', [261, 347, 117, 63]),
  s(2, '206S', 'Lab', 'lab', [430, 252, 124, 100]),
  s(2, '207S', 'Science Equiptment Room', 'office', [430, 352, 124, 58]),
  s(2, '201A', 'Art Studio', 'arts', [647, 89, 187, 321]),
  s(2, '204E', 'ES Classroom', 'classroom', [928, 141, 67, 108]),
  s(2, '205E', 'ES Classroom', 'classroom', [995, 141, 96, 80]),
  s(2, '206E', 'ES Classroom', 'classroom', [1153, 154, 97, 59]),
  s(2, '203E', 'ES Classroom', 'classroom', [928, 249, 67, 98]),
  s(2, '260E', 'Muti-purpose area', 'open', [995, 221, 158, 126]),
  s(2, '207E', 'ES Classroom', 'classroom', [1153, 249, 67, 98]),
  s(2, '202E', 'ES Classroom', 'classroom', [928, 347, 98, 63]),
  s(2, '201E', 'ES Classroom', 'classroom', [1026, 347, 98, 63]),
  s(2, '208E', 'ES Classroom', 'classroom', [1153, 347, 67, 63]),
  // Classroom wing, row beside the atrium
  s(2, '201C', 'Classroom', 'classroom', [355, 596, 98, 105]),
  s(2, '202C', 'Classroom', 'classroom', [453, 596, 100, 105]),
  s(2, '203C', 'Classroom', 'classroom', [642, 596, 98, 105]),
  s(2, '204C', 'Classroom', 'classroom', [740, 596, 99, 105]),
  s(2, '205C', 'Classroom', 'classroom', [928, 596, 98, 105]),
  s(2, '206C', 'Classroom', 'classroom', [1026, 596, 99, 105]),
  // Classroom wing, outer row (across corridor 257A) — codes as printed
  s(2, '120C', 'Classroom', 'classroom', [260, 732, 67, 98], { issue: DUPLICATE_CODE }),
  s(2, '119C', 'Classroom', 'classroom', [327, 732, 63, 98], { issue: DUPLICATE_CODE }),
  s(2, '118C', 'Classroom', 'classroom', [390, 732, 63, 98], { issue: DUPLICATE_CODE }),
  s(2, '117C', 'Classroom', 'classroom', [453, 732, 65, 98], { issue: DUPLICATE_CODE }),
  s(2, '116C', 'Classroom', 'classroom', [518, 732, 100, 98], { issue: DUPLICATE_CODE }),
  s(2, '115C', 'Classroom', 'classroom', [644, 732, 65, 98], { issue: DUPLICATE_CODE }),
  s(2, '114C', 'Classroom', 'classroom', [709, 732, 63, 98], { issue: DUPLICATE_CODE }),
  s(2, '113C', 'Classroom', 'classroom', [772, 732, 64, 98], { issue: DUPLICATE_CODE }),
  s(2, '112C', 'Classroom', 'classroom', [864, 732, 98, 98], { issue: DUPLICATE_CODE }),
  s(2, '211C', 'Classroom', 'classroom', [962, 732, 64, 98]),
  s(2, '210C', 'Classroom', 'classroom', [1026, 732, 63, 98]),
  s(2, '209C', 'Classroom', 'classroom', [1089, 732, 65, 98]),
  s(2, '208C', 'Classroom', 'classroom', [1154, 732, 66, 98]),
  s(2, '241C', 'Floating Box I', 'other', [553, 830, 89, 34], {
    requestable: true,
    near: 'Outer edge of the classroom wing, outside Classroom 116C (Floor 2 plan). The entrance is not clear on the plan.',
  }),
  s(2, '342C', 'Floating Box II', 'other', [838, 830, 58, 34], { issue: ODD_CODE }),
];

// Stairs drawn on the plans (approximate). Used as landmarks on the map only.
// Lifts are not marked: the plans do not label them, so we do not guess.
export const STAIRS = {
  1: [
    [169, 456, 40, 129],
    [169, 178, 17, 36],
    [543, 577, 54, 106],
    [860, 577, 49, 106],
    [1197, 714, 31, 58],
  ],
  2: [
    [169, 155, 37, 88],
    [169, 468, 43, 110],
    [553, 606, 48, 92],
    [878, 606, 50, 92],
    [605, 278, 45, 102],
    [1165, 215, 70, 34],
  ],
};

// Building outline blocks for the simplified map (approximate).
export const BLOCKS = {
  1: [
    [36, 112, 150, 716],     // admin / lobby block (M)
    [250, 150, 300, 260],    // cafeteria block (S)
    [636, 80, 186, 324],     // arts block (A)
    [875, 106, 355, 298],    // elementary block (E)
    [250, 404, 980, 173],    // open hall
    [250, 577, 980, 233],    // classroom wing (C)
  ],
  2: [
    [36, 124, 172, 726],
    [255, 146, 304, 268],
    [642, 80, 196, 334],
    [922, 134, 334, 280],
    [250, 577, 980, 290],
  ],
};

// The open-to-below atrium on Floor 2 (plan label 挑空).
export const VOIDS = {
  2: [[262, 440, 660, 150]],
};

export const spaceById = (id) => SPACES.find((sp) => sp.id === id);
export const requestableSpaces = () => SPACES.filter((sp) => sp.requestable);
