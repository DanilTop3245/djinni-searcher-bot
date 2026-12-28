const djinni = require('./djinni');
const dou = require('./dou');
const happymonday = require('./happymonday');
const freehire = require('./freehire');
const remotive = require('./remotive');
const remoteok = require('./remoteok');
const himalayas = require('./himalayas');
const jobicy = require('./jobicy');
const arbeitnow = require('./arbeitnow');
const weworkremotely = require('./weworkremotely');
const workingnomads = require('./workingnomads');
const jobspresso = require('./jobspresso');

const SOURCES = [
  djinni,
  dou,
  happymonday,
  freehire,
  remotive,
  remoteok,
  himalayas,
  jobicy,
  arbeitnow,
  weworkremotely,
  workingnomads,
  jobspresso
];

const SOURCE_MAP = new Map(SOURCES.map(s => [s.id, s]));
const ALL_SOURCE_IDS = SOURCES.map(s => s.id);
const UA_SOURCE_IDS = SOURCES.filter(s => s.region === 'UA').map(s => s.id);
const GLOBAL_SOURCE_IDS = SOURCES.filter(s => s.region !== 'UA').map(s => s.id);

function getSource(id) {
  return SOURCE_MAP.get(id) || null;
}

module.exports = {
  SOURCES,
  SOURCE_MAP,
  ALL_SOURCE_IDS,
  UA_SOURCE_IDS,
  GLOBAL_SOURCE_IDS,
  getSource,
  djinni
};
