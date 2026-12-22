// Tunable model constants. scripts/check-accuracy.mjs compares midday driving and
// Bay Area cycling with times from road-routing engines. Rush hour, transit, walking
// and New York cycling have not been checked against an outside source.

export const CFG = {
  // Effective straight-line speeds in km/h. Street-network detour is folded
  // in (real route distance is ~1.25-1.4x the straight line), so these are
  // intentionally lower than odometer speeds.
  speeds: {
    walk: 3.7,
    bike: 14.0,
    driveLocal: 26.0,
    driveLocalRush: 17.0,
  },

  fwyEff: 0.93,        // fraction of signed freeway speed achieved off-peak
  rampMin: 1.0,        // minutes to get on/off a freeway
  driveStartMin: 2.0,  // park + walk at the destination end
  bikeStartMin: 1.5,   // lock up / unlock

  transit: {
    accessKm: 1.7,        // max walk to a station entrance
    boardMin: 1.0,        // street to platform
    waitCapPeak: 12,      // riders time long-headway trips; cap expected wait
    waitCapOff: 16,
    // The land cell nearest these stations is across the water. Start the walk
    // from this point on the station's own side instead.
    walkFrom: {
      "ferry:alameda-main-street": [-122.2945, 37.7885], // not Oakland
      "mnr:184": [-73.9285, 40.836], // Highbridge Yard: the Bronx, not Manhattan
    },
  },

  maxMinutes: 95,
  thresholds: [15, 30, 45, 60, 75, 90],

  // Used if research data is missing a corridor. Time multipliers at PM rush.
  rushFactorDefaults: {
    bay_bridge: 1.9,
    "80_berkeley": 1.8,
    carquinez_80: 1.4,
    "101_peninsula": 1.6,
    "280_peninsula": 1.45,
    "880_east_bay": 1.7,
    "580_tri_valley": 1.7,
    richmond_bridge: 1.5,
    "24_caldecott": 1.6,
    "680_corridor": 1.55,
    "101_marin": 1.55,
    "92_san_mateo_bridge": 1.6,
    "92_east": 1.4,
    "84_dumbarton": 1.5,
    "84_other": 1.3,
    "87_85_237_south_bay": 1.6,
    "17_santa_cruz": 1.5,
    "37_north_bay": 1.7,
    "4_east_county": 1.6,
    "1_coastal": 1.25,
    link: 1.25,
    other: 1.35,
  },
};
