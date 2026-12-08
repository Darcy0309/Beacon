/**
 * The phone and chat button at the bottom right (Dec 2026, in place of the top bar's phone button): a thin strip on
 * the right edge until the pointer comes to it, then the button; pointing at the button
 * puts it away and brings out a phone and a chat icon round it; the chat opens every conversation in a large window,
 * where a new one can be started and an old one answered.
 *
 * Puts back what it changed.
 *
 *   node tests/run.mjs tests/e2e/quick-dock.test.mjs
 */
import { check, finish, section, sleep, until } from "../support/assert.mjs";
import { signIn } from "../support/auth.mjs";
import { sql, lit } from "../support/db.mjs";
import { onSameProject } from "../support/fixtures.mjs";
import { launchBrowser } from "../support/browser.mjs";

const id = (email) => Number(sql(`select id from public.users where email=${lit(email)}`));
const AGENT = id("agent@beacon.test");
const SEAN = id("sean@beacon.test");
const AGENT_NAME = sql(`select first_name || ' ' || last_name from public.users where id = ${AGENT}`);
const restore = onSameProject(SEAN, AGENT);
const clear = () => sql("delete from public.notifications where body like 'dock-test%'; delete from public.chat_groups where name like 'Dock test%'");
// A conversation that is new to this test: none between them to begin with.
const earlier = sql(`select count(*) from public.notifications where kind = 'message' and ((user_id = ${SEAN} and sender_id = ${AGENT}) or (user_id = ${AGENT} and sender_id = ${SEAN}))`);
clear();

const opacity = (page, sel) => page.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? Number(getComputedStyle(el).opacity) : -1; })()`);
const centre = (page, sel) => page.ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`);

// The strip, then the button, then its icons: as a person points their way to them.
const reveal = async (page) => {
  await page.hover("[data-quick-strip]");
  await until(async () => (await opacity(page, "[data-quick-dock]")) > 0.95);
  await sleep(300); // the button settles where it comes out
  await page.hover("[data-quick-button]");
  return until(async () => (await opacity(page, "[data-quick=chat]")) > 0.95);
};

const browser = await launchBrowser();
try {
  const sean = await (await browser.newContext({ as: "sean@beacon.test" })).newPage({ width: 1440, height: 900 });
  await sean.go("/", 5000);

  section("The button at the bottom right");
  check("only a thin strip on the right edge to begin with", Boolean(await until(() => sean.ev(`(() => { const r = document.querySelector('[data-quick-strip] > span')?.getBoundingClientRect();
    return r && r.width <= 6 && r.right >= innerWidth - 1 && r.bottom > innerHeight - 80; })()`), { timeout: 10000 }))
    && (await opacity(sean, "[data-quick-dock]")) < 0.05, `dock opacity ${await opacity(sean, "[data-quick-dock]")}`);
  check("…its icons put away too", (await opacity(sean, "[data-quick=phone]")) < 0.1 && (await opacity(sean, "[data-quick=chat]")) < 0.1);
  await sean.hover("[data-quick-strip]");
  check("pointing at the strip brings the button out", Boolean(await until(async () => (await opacity(sean, "[data-quick-dock]")) > 0.95 && (await opacity(sean, "[data-quick-strip]")) < 0.05)));
  await sleep(400);
  const button = await centre(sean, "[data-quick-button]");
  check("…at the bottom right", button.x > 1440 - 80 && button.y > 900 - 80, JSON.stringify(button));
  await sean.hover("[data-quick-button]");
  check("pointing at it puts the button away", Boolean(await until(async () => (await opacity(sean, "[data-quick-button]")) < 0.05)));
  check("…and brings out the phone and the chat", Boolean(await until(async () => (await opacity(sean, "[data-quick=phone]")) > 0.95 && (await opacity(sean, "[data-quick=chat]")) > 0.95)));
  await sleep(600);
  const phoneAt = await centre(sean, "[data-quick=phone]");
  const chatAt = await centre(sean, "[data-quick=chat]");
  const dist = (p) => Math.hypot(p.x - button.x, p.y - button.y);
  check("…round it, on one circle: the phone to its left, the chat above", phoneAt.x < button.x - 40 && chatAt.y < button.y - 40
    && Math.abs(dist(phoneAt) - dist(chatAt)) < 4, JSON.stringify({ button, phoneAt, chatAt }));
  await sean.hover({ x: 400, y: 300 });
  check("pointing away puts it all back, to the strip", Boolean(await until(async () => (await opacity(sean, "[data-quick=chat]")) < 0.1
    && (await opacity(sean, "[data-quick-dock]")) < 0.05 && (await opacity(sean, "[data-quick-strip]")) > 0.95)));

  section("The chat window");
  await reveal(sean);
  await sean.mouseClick("[data-quick=chat]");
  check("the chat opens in a large window", Boolean(await until(() => sean.ev(`(() => { const r = document.querySelector('[data-chat-window]')?.getBoundingClientRect(); return r && r.width > 900 && r.height > 500; })()`))));
  await until(() => sean.ev(`!!document.querySelector('[data-chat-new]')`)); // once the list is in
  await sean.click("[data-chat-new]");
  await until(() => sean.ev(`!!document.querySelector('[data-chat-person]')`));
  await sean.fill("[data-chat-find]", AGENT_NAME.split(" ")[0]);
  check("New chat finds someone to write to", Boolean(await until(() => sean.ev(`!!document.querySelector('[data-chat-person="${AGENT}"]')`))));
  await sean.click(`[data-chat-person="${AGENT}"]`);
  check("…and opens a conversation with them", Boolean(await until(() => sean.ev(`document.querySelector('[data-chat-with]')?.textContent === ${JSON.stringify(AGENT_NAME)} && !!document.querySelector('[data-chat-window] textarea[name="body"]')`))));
  await sean.fill('[data-chat-window] textarea[name="body"]', "dock-test First one from the chat window");
  await sean.key("Enter");
  check("the first message goes as a direct message", Boolean(await until(() => sql(`select count(*) from public.notifications where user_id = ${AGENT} and sender_id = ${SEAN} and kind = 'message' and body = 'dock-test First one from the chat window'`) === "1")),
    earlier === "0" ? "" : `(they had ${earlier} messages before)`);
  check("…and shows in the conversation", Boolean(await until(() => sean.ev(`document.querySelector('[data-chat-window] [role=log]')?.innerText.includes('First one from the chat window')`))));

  section("The other side");
  const agent = await (await browser.newContext({ as: "agent@beacon.test" })).newPage({ width: 1440, height: 900 });
  await agent.go("/", 5000);
  await reveal(agent);
  await agent.mouseClick("[data-quick=chat]");
  check("the conversation is in their list, unread", Boolean(await until(() => agent.ev(`!!document.querySelector('[data-chat-conversation="${SEAN}"] [data-chat-unread]')`))));
  await agent.click(`[data-chat-conversation="${SEAN}"]`);
  check("opening it shows the message", Boolean(await until(() => agent.ev(`document.querySelector('[data-chat-window] [role=log]')?.innerText.includes('First one from the chat window')`))));
  check("…and reads it", Boolean(await until(() => sql(`select read_at is not null from public.notifications where user_id = ${AGENT} and body = 'dock-test First one from the chat window'`) === "t")));
  await agent.fill('[data-chat-window] textarea[name="body"]', "dock-test Got it, thanks");
  await agent.key("Enter");
  check("their answer goes as a reply", Boolean(await until(() => sql(`select count(*) from public.notifications where user_id = ${SEAN} and sender_id = ${AGENT} and reply_to is not null and body = 'dock-test Got it, thanks'`) === "1")));
  check("…and comes up in the first window by itself", Boolean(await until(() => sean.ev(`document.querySelector('[data-chat-window] [role=log]')?.innerText.includes('Got it, thanks')`), { timeout: 12000 })));

  section("Names only");
  const header = await sean.ev(`document.querySelector('[data-chat-with]').parentElement.innerText`);
  check("no role by the name in the conversation", header.includes(AGENT_NAME) && !/\b(admin|administrator|manager|agent|client)\b/i.test(header), header);
  await sean.click("[data-chat-new]");
  await until(() => sean.ev(`!!document.querySelector('[data-chat-person]')`));
  check("…nor in the list of people", !/\b(admin|administrator|manager|agent|client)\b/i.test(await sean.ev(`[...document.querySelectorAll('[data-chat-person]')].map((b) => b.innerText).join(' ')`)));

  section("Group chat");
  const MIKE = id("mike@beacon.test");
  const ADMIN = id("admin@beacon.test");
  await sean.click("[data-chat-back]");
  await sean.click("[data-chat-new-group]");
  check("New group asks for a name and people", Boolean(await until(() => sean.ev(`!!document.querySelector('[data-group-name-input]') && !!document.querySelector('[data-chat-person]')`))));
  await sean.fill("[data-group-name-input]", "Dock test team");
  await sean.fill("[data-chat-find]", "");
  await until(() => sean.ev(`!!document.querySelector('[data-chat-person="${MIKE}"]') && !!document.querySelector('[data-chat-person="${ADMIN}"]')`));
  await sean.click(`[data-chat-person="${MIKE}"]`);
  check("…one picked isn't enough", await sean.ev(`document.querySelector('[data-group-create]').disabled`));
  await sean.click(`[data-chat-person="${ADMIN}"]`);
  await sean.click("[data-group-create]");
  check("the group is made, with the three of them", Boolean(await until(() => sql(`select count(*) from public.chat_group_members m join public.chat_groups g on g.id = m.group_id where g.name = 'Dock test team' and m.user_id in (${SEAN}, ${MIKE}, ${ADMIN})`) === "3")));
  check("…and opens", Boolean(await until(() => sean.ev(`document.querySelector('[data-group-name]')?.textContent === 'Dock test team'`))));
  await sean.fill('[data-group-thread] textarea[name="body"]', "dock-test Hello team");
  await sean.key("Enter");
  check("a message to the group", Boolean(await until(() => sql(`select count(*) from public.chat_group_messages where body = 'dock-test Hello team'`) === "1")));
  const mike = await (await browser.newContext({ as: "mike@beacon.test" })).newPage({ width: 1440, height: 900 });
  await mike.go("/", 5000);
  check("someone in it sees a dot on the strip", Boolean(await until(() => mike.ev(`!!document.querySelector('[data-quick-unread]')`))));
  await reveal(mike);
  await mike.mouseClick("[data-quick=chat]");
  const GROUP = sql("select id from public.chat_groups where name = 'Dock test team'");
  check("…the group in their list, unread", Boolean(await until(() => mike.ev(`!!document.querySelector('[data-chat-group="${GROUP}"] [data-chat-unread]')`))));
  await mike.click(`[data-chat-group="${GROUP}"]`);
  check("…its message, with who wrote it", Boolean(await until(() => mike.ev(`(document.querySelector('[data-group-thread] [role=log]')?.innerText ?? '').includes('Hello team') && document.querySelector('[data-group-thread] [role=log]').innerText.includes('Sean')`))));
  await mike.fill('[data-group-thread] textarea[name="body"]', "dock-test Morning all");
  await mike.key("Enter");
  check("their answer comes up for the others by itself", Boolean(await until(() => sean.ev(`document.querySelector('[data-group-thread] [role=log]')?.innerText.includes('Morning all')`), { timeout: 12000 })));
  check("…no adding people for someone who didn't start it", !(await mike.ev(`!!document.querySelector('[data-group-add]')`)));

  section("No phone for a client");
  const client = await (await browser.newContext({ as: "client@beacon.test" })).newPage({ width: 1440, height: 900 });
  await client.go("/", 5000);
  check("the button, with the chat only", Boolean(await until(() => client.ev(`!!document.querySelector('[data-quick=chat]')`)))
    && !(await client.ev(`!!document.querySelector('[data-quick=phone]')`)));
} finally {
  restore("Quick dock");
  clear();
  browser.close();
}

finish("quick dock");
