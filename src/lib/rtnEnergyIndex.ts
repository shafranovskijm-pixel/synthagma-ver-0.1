// September 2026 energy workbook, release-bound public metadata only.
// coverage values: sheet rows, module rows, disputed rows, specialist rows.
// flags by ascending question ID: topic digit + two hex digits for workbook
// columns C through H. No answers, stems, individual IDs or learner records.
export const energyOriginal = {
  "source_id": "69bb9b88-ac67-408f-9977-53a92afed950",
  "source_revision_id": "9ece8edd-746e-4216-86a3-1c87f6d6f9fd",
  "sha256": "d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db"
} as const;

export interface EnergyEdition {
  code: string; bank: string; revision: string; release: string; moduleFrom: string;
  sourceCount: number; count: number; idsDigest: string; topics: readonly string[]; flags: string;
  coverage: Readonly<Record<string, readonly [number, number, number, number]>>;
}

export const energyEditions: readonly EnergyEdition[] = [
  {
    code: "ENERGY-I-AUTHORIAL-CORE",
    bank: "5395768f-966c-4e66-ae20-f3b385c60336",
    revision: "095d20c4-c565-493f-83fd-f5faa186cbe3",
    release: "d2e32592-b6ce-42d1-af44-dcc9a36482de",
    moduleFrom: "2026-11-29",
    sourceCount: 569,
    count: 112,
    idsDigest: "61e7705c967902f1355eae4cfb089ae5ca367263ef6163d0b8e7bc4af04e7d3b",
    topics: ["Охрана труда в электроустановках", "Работа с персоналом", "Эксплуатация электроустановок потребителей", "Первая помощь"],
    flags: "03b03f33f33f23f13b33f33f03b33f03e03f23b23f03f03f03a03f23303b33f23303b13b03b23f13b03b03b03b03b13b03b03b13b13b23203a13b33f03e03b13f23213f13f03a03b03b03b03b03b03f33f13f13f03b03f13b03b03b03b03f23223203b33f13f23b23f13b33f13b13b13b03b03f03b13b03f03b13b03b03b13f13f03b03b13b03b13b23b23223a13b13b23b13f03b13b13f13f03b03b33f03f33f13b03f13f03b13f",
    coverage: {"CE": [122, 41, 0, 0], "CF": [435, 99, 0, 0], "CG": [461, 101, 0, 0], "CH": [461, 101, 0, 0], "DE": [125, 43, 0, 0], "DF": [507, 105, 1, 0], "DG": [562, 112, 1, 0], "DH": [562, 112, 1, 0]},
  },
  {
    code: "ENERGY-II-AUTHORIAL-CORE",
    bank: "64084d11-6ea6-40e2-9285-c7e4665f0814",
    revision: "43b6362f-0576-40fd-8807-d1b873f58c31",
    release: "96f788d6-9ff8-4d4f-a66f-2ffeb96eefd8",
    moduleFrom: "2026-11-29",
    sourceCount: 841,
    count: 112,
    idsDigest: "da203948a93e961c9f1c5a0c16fbe63a5e987369c5891f49a15f5df13c0fb8b4",
    topics: ["Охрана труда в электроустановках", "Работа с персоналом", "Эксплуатация электроустановок потребителей", "Первая помощь"],
    flags: "13b03b03f13b23213f13b23b03b03f23f03b13b03b03b13b03b23b13b13b03f03b03b13f13f03b03b03f13b13f03f33f13b13b33f23f23303b13b13f13f03b33f03b23203a03b03b03b33f23f03f33f23b03f23233f03a33f13f03b03f03f13f13b03b03e13f03b13b03f13b03b33f03b23b03e03b13f13f03b23a03b23f03b33f33f03b13f13b13b03b13b03b13b23203a03b13f03f03b23303b33f33f03f23203b03b03b13b13b",
    coverage: {"CE": [122, 41, 0, 0], "CF": [654, 99, 0, 0], "CG": [686, 101, 0, 0], "CH": [686, 101, 0, 0], "DE": [125, 43, 0, 0], "DF": [773, 105, 1, 0], "DG": [834, 112, 1, 0], "DH": [834, 112, 1, 0]},
  },
  {
    code: "ENERGY-III-FIRST-AID",
    bank: "d927d1c2-4c93-475d-b97d-fbaf9f06d234",
    revision: "40661130-52e2-4078-8e3f-c3d81479c365",
    release: "50e8f75b-a85c-47b2-b49e-390db2370909",
    moduleFrom: "2026-11-29",
    sourceCount: 276,
    count: 12,
    idsDigest: "65846f004620fd4752ef78701203dcdff8c6a837a9922300409c8f1989ae2121",
    topics: ["Первая помощь"],
    flags: "000000000000000000000000000000000000",
    coverage: {"sheet": [276, 12, 0, 0]},
  },
  {
    code: "ENERGY-IV-FIRST-AID",
    bank: "1195645f-9deb-4610-a3a8-38ca0f22fdf9",
    revision: "d81a2af9-7a7b-4fbd-b69b-068e8771f2ff",
    release: "4c599f63-3b85-483d-8b04-42297772d9a1",
    moduleFrom: "2026-11-29",
    sourceCount: 276,
    count: 12,
    idsDigest: "8b009df8f2681f92a9090628e1e41b0a6c5b24a56522765ab6b61446b9b08a64",
    topics: ["Первая помощь"],
    flags: "000000000000000000000000000000000000",
    coverage: {"sheet": [276, 12, 0, 0]},
  },
  {
    code: "ENERGY-V-AUTHORIAL-CORE",
    bank: "525935a5-3d75-4591-a533-a44c0f872673",
    revision: "658372f8-5e1c-482f-a40e-df046899b87b",
    release: "ef099f06-962d-4f89-b8c9-56d4d2d33e5e",
    moduleFrom: "2026-11-29",
    sourceCount: 701,
    count: 251,
    idsDigest: "1224a29b5368d3c1dd221206cd853ecfa85cb97109d26973c834e1a8b52e80c2",
    topics: ["Охрана труда в электроустановках", "Работа с персоналом", "Эксплуатация электроустановок потребителей", "Первая помощь", "Спецтема · грузоподъёмные краны", "Спецтема · кабельные линии", "Спецтема · установки выше 6 000 В", "Спецтема · электродвигатели как основное оборудование", "Спецтема · электротехнические лаборатории"],
    flags: "03b33f23f13b13b03f03b03b83b03b03b03f63273313f83a03b03b23b23f13f03e63233f03b63263203b63213b13f03f03b63263223353313b33f73313f63233f63213b63233f03b33f03b83b63263263203b83b63213f83343a63a53143b03f63263283b03b83b63263253163233f63263283a43b03b63283b63273303b63a63283b03b63213f23f63a83b43b03b63203f13b03b23b13f63213b83b13f83b43b13b13b03f73363203a63263213f03b53303b03f03b03b33f03b03b83b03b63213b23b63283b33f33f63263a83b63263263203a83b63203f63203b13f03b03b63203b03f03b63213b63283b63273383b63203b13b03b03b13b03f23203b13b03b03f03b53223203f33f23a63283b03b83b53153313f03b63223203f03a13f13b03b03b03b23363213b53113b13b63263203b63223f03b83b03b03b03b53183b23203b63283b03b33f83b53103b63203b13b23b63203b03f63263263283b03a13b03b03b73363263263253303e03a03b83a03f03b23263213f",
    coverage: {"CE": [121, 44, 0, 0], "CF": [390, 151, 0, 99], "CG": [448, 170, 1, 135], "CH": [448, 170, 1, 135], "DE": [124, 46, 0, 0], "DF": [473, 167, 1, 110], "DG": [687, 245, 2, 273], "DH": [687, 245, 2, 273]},
  },
  {
    code: "ENERGY-V-NONINDUSTRIAL-CORE",
    bank: "b4c1847e-0329-4da2-b5c9-1a26bf4aaeba",
    revision: "c9d9ec62-8362-4c93-a0ed-e31946de94f5",
    release: "a00aebe9-e8ce-44f2-8ab0-7e2079269686",
    moduleFrom: "2026-11-29",
    sourceCount: 81,
    count: 60,
    idsDigest: "9a128a025acaedceac81c9e66525fc6c3986d26300faab59088d4a020954c38e",
    topics: ["Охрана труда в электроустановках", "Работа с персоналом", "Эксплуатация электроустановок потребителей", "Первая помощь"],
    flags: "33f23223233f23f03f03b33f03b03b23f03b23f03b33f03b03b23323b03f03b03b03f03b03f33f13f33f03b23203b03b03f23f23b03b33f03f03b03f33f33f23f03f23b33f03b13f03f23323223223a03b23b03f33f03f33f03b",
    coverage: {"CE": [45, 30, 0, 0], "CF": [73, 52, 0, 0], "CG": [75, 54, 0, 0], "CH": [75, 54, 0, 0], "DE": [45, 30, 0, 0], "DF": [74, 53, 0, 0], "DG": [81, 60, 0, 0], "DH": [81, 60, 0, 0]},
  },
  {
    code: "ENERGY-VI-CONSUMER-PERSONNEL-FIRSTAID",
    bank: "9099cfba-dfc9-4819-8f2c-31d2210c9df3",
    revision: "79fb2002-62e0-4ec9-94a6-b830a28fe0a9",
    release: "3f190d37-6a67-44d5-9ba3-e030bca536ce",
    moduleFrom: "2026-11-29",
    sourceCount: 452,
    count: 62,
    idsDigest: "6c30cca2adb612e8d930005031c97d973dcffefab80957a8323f6eac8e4b8a26",
    topics: ["Работа с персоналом", "Эксплуатация электроустановок потребителей", "Первая помощь"],
    flags: "100100000100200100100000200100000200000000000000200100000000100000000000100000000200000100200000000200100000000200200000100000000100000000000100000000000000100200000200100000000100200000",
    coverage: {"sheet": [452, 62, 0, 0]},
  },
];
