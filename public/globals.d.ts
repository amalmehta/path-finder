// What the front end uses without importing: the two libraries loaded as plain
// scripts in index.html, and the bridge the Mac app adds to the window.
declare const L: any;
declare const topojson: any;
interface Window { pathFinder?: any; L?: any; topojson?: any }
