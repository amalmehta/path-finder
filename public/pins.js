// pins: the questions every way of making a pin asks the same way.
import { el } from "./dom.js";
import { shortName } from "./lib.js";
import { announce, api } from "./app.js";

/**
 * Make a pin, asking first if it looks like one you already have.
 *
 * The server answers rather than refusing, because wanting to dive somewhere
 * you have already walked is a real second entry and only the person can say
 * which this is. Every way a pin gets made goes through here, so the question
 * reads the same wherever it comes up.
 *
 * `ask` is handed the sentence and returns true to add it anyway. A caller
 * with nowhere to put a question can leave it out, and then a duplicate is
 * simply not made and the caller is told so.
 */
export async function makePin(fields, ask) {
  let out = await api("/pins", "POST", fields);
  if (!out.needsConfirm) return { made: true, map: out };

  const { match, what } = out.clash;
  const said = `${shortName(match)} is ${what}.`;
  if (!ask || !(await ask(said))) return { made: false, said };

  out = await api("/pins", "POST", { ...fields, allow: true });
  return { made: true, map: out, said };
}

/** A yes/no put inline, resolving when one of the two is pressed. */
export function askInline(host, question, yes = "Add it anyway", no = "Leave it") {
  return new Promise((resolve) => {
    const box = el("div", { class: "confirm" },
      el("span", { text: `${question} ` }),
      el("button", { class: "btn ghost small", text: yes, onclick: () => { box.remove(); resolve(true); } }),
      el("button", { class: "btn ghost small", text: no, onclick: () => { box.remove(); resolve(false); } }),
    );
    host.append(box);
    announce(question);
  });
}

