// Access to the Dungeon Boring Engine (tools library, engine build, VDC-BASIC) from this project.
// DBE is not a package: its modules are imported by path (DBE_DIR, default ~/git/dungeonboringengine).
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DBE = process.env.DBE_DIR || join(homedir(), 'git', 'dungeonboringengine');
export const VDC = process.env.VDCBASIC_DIR || join(homedir(), 'git', 'vdc-basic');

/** import a module of the DBE tools library, e.g. lib('core/tex.js') */
export const lib = (rel) => import(pathToFileURL(join(DBE, 'tools', 'js', rel)).href);
