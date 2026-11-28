/**
 * The visitor's computer, so the site offers the install that runs on it: the PowerShell line on
 * Windows, the curl line elsewhere, and the Mac app only on a Mac.
 *
 * Runs in the document head before paint (routes/__root.tsx) and marks `<html>`:
 * - `data-os`: `mac`, `windows`, `linux`, or `other` (phones and tablets, which install nothing
 *   themselves: an iPad says it's a Mac, so a Mac with a touch screen counts as one).
 * - `data-install`: the command shown, `windows` or `unix`; the visitor can switch it
 *   ({@link showInstall}), for a computer other than the one they're reading on.
 *
 * Both commands are in the page and CSS shows one (the `os-mac` and `install-windows` variants in
 * styles.css), so the server's HTML is the same for everyone and nothing changes after it loads.
 * Kept as a string because it's inlined into the document head.
 */
export const platformInitScript = `(function(){try{var n=navigator,u=n.userAgent||'',p=(n.userAgentData&&n.userAgentData.platform)||n.platform||'',t=n.maxTouchPoints>1,o;if(/^Win|Windows/i.test(p)||/Windows NT/.test(u))o='windows';else if(/iPhone|iPad|iPod|Android/i.test(u)||(/^Mac/.test(p)&&t))o='other';else if(/^Mac/i.test(p)||/Macintosh/.test(u))o='mac';else if(/Linux|X11|CrOS/i.test(p+' '+u))o='linux';else o='other';var d=document.documentElement;d.setAttribute('data-os',o);d.setAttribute('data-install',o==='windows'?'windows':'unix');}catch(e){}})();`

export type InstallKind = 'unix' | 'windows'

/** Shows the other install command everywhere on the page (both CTAs). */
export function showInstall(kind: InstallKind) {
  document.documentElement.setAttribute('data-install', kind)
}
