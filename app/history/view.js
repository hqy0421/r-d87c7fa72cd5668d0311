import { ledgerIndex } from "./ledger.js";
import { openReceipt, reviewBookmark } from "./shelf.js";
import { destinationId, linkLabel } from "../registry/links.js";
import { scopeLabel } from "../policy/scope.js";
import { decisionText } from "../policy/decision.js";
import {
  button, choiceList, element, folded, group, heading, labeled, panel, select,
  stats, status, table, text, token,
} from "../desk/elements.js";
import { candidateTable, decisionBadge, labelOf } from "../desk/forms.js";

function ledgerFilter(ui, ledger) {
  const groups = ledgerIndex(ledger);
  const options = [
    { value: "", label: "全部分册" },
    ...groups.map(item => ({
      value: item.id,
      label: item.id + " · 已接纳 " + item.accepted + "/" + item.total,
    })),
  ];
  const control = select(options, ui.filters.ledger);
  control.addEventListener("change", () => {
    ui.filters.ledger = control.value;
    ui.render();
  });
  return labeled("来源分册", control);
}

function bookmarkNotes(review) {
  return table(
    ["凭据", "分册", "对应页面", "登记说明"],
    review.evidence.map(entry => [
      token(entry.id),
      entry.ledger,
      token(entry.route),
      entry.note,
    ]),
    review.bookmark.link.kind === "route" ? "书签直接引用页面" : "未找到该名称的凭据",
  );
}

function openedPage(ui, id) {
  const result = ui.opening;
  if (!result || result.receipt.bookmark !== id) return null;
  if (!result.opened) {
    return panel("打开结果", status(decisionText(result.decision), false));
  }
  const page = result.page;
  return panel("已打开的登记页",
    group("spread", heading(4, page.title), token(page.id)),
    text(labelOf(page.area) + " · " + (page.section ? "定位到 " + page.section : "整页")),
    table(
      ["章节", "登记标识", "资料占用"],
      page.contents.map(item => [item.title, token(item.id), item.units]),
      "页面没有分节",
    ),
  );
}

function historyTable(receipt) {
  const current = destinationId(receipt.destination);
  const rows = (receipt.history ?? []).map((claim, index) => [
    index + 1,
    token(destinationId(claim.destination)),
    claim.revision,
    claim.serial,
    claim.evidence.length ? claim.evidence.map(id => token(id)) : "直接指定页面",
  ]);
  rows.push([
    rows.length + 1,
    group("stack", token(current), status("当前书架记录", true)),
    receipt.revision,
    receipt.serial,
    receipt.evidence.length ? receipt.evidence.map(id => token(id)) : "直接指定页面",
  ]);
  return table(["次序", "认领去处", "登记册", "认领号", "所据凭证"], rows, "这条书架记录还没有改收沿革");
}

function confirmPane(ui, pending, receipt) {
  if (!pending || pending.bookmark !== receipt.bookmark) return null;
  const cancel = button("保留原书架记录", () => ui.run(() => {
    ui.pendingConfirm = null;
    return { ok: true, detail: receipt.label + " · 未改收，沿用原认领记录" };
  }), { id: "keep-receipt" });
  const confirm = button("确认改收到 " + pending.destinationId, () => ui.run(() => {
    const confirmation = ui.pendingConfirm;
    const result = ui.session.confirmAccept(receipt.bookmark, confirmation);
    if (result.ok) ui.pendingConfirm = null;
    return result;
  }), { primary: true, id: "confirm-reroute" });
  return panel("确认改收",
    status("目录更正后唯一去处发生变化，需要值班员确认具体去处", false),
    table(["核对项", "去处"], [
      [group("stack", text("原书架记录"), text("登记册 " + receipt.revision, "muted")), token(destinationId(receipt.destination))],
      [group("stack", text("当前唯一去处"), text("登记册 " + pending.revision, "muted")), token(pending.destinationId)],
    ], ""),
    text("确认时会按当前登记册再次核对；复核未通过或去处又有变化时，原书架记录继续保留。", "muted"),
    group("controls", confirm, cancel),
  );
}

function receiptPane(ui, receipt) {
  if (!receipt) return panel("读者书架", text("接纳后将在此生成认领记录。", "empty"));
  const check = openReceipt(ui.session.catalog, receipt);
  const open = () => ui.run(() => {
    const result = ui.session.open(receipt.bookmark);
    ui.opening = result;
    return result;
  });
  return panel("读者书架",
    group("spread",
      token(destinationId(receipt.destination)),
      status(check.opened ? "当前可打开" : "当前受限", check.opened),
    ),
    text("认领 " + receipt.serial + " · 登记册 " + receipt.revision + " · " + scopeLabel(receipt.scope)),
    text("原始引用 " + linkLabel(receipt.request), "muted"),
    group("controls", button("打开已接纳书签", open, { id: "open-bookmark" })),
    folded("查询前后认领（" + ((receipt.history?.length ?? 0) + 1) + " 次）", historyTable(receipt)),
  );
}

export function historyView(ui) {
  const { state, catalog } = ui.session;
  const ledger = state.history;
  const visible = ledger.bookmarks.filter(row => !ui.filters.ledger || row.ledger === ui.filters.ledger);
  const bookmark = ui.selected("bookmark", visible);
  const records = visible.map(row => ({
    id: row.id,
    title: row.label,
    note: row.ledger + " · 第 " + row.generation + " 期",
  }));
  const nav = group("column",
    ledgerFilter(ui, ledger),
    choiceList(records, bookmark?.id, id => ui.choose("bookmark", id)),
  );
  if (!bookmark) return panel("历史书签", nav, text("该分册没有书签。"));
  const review = reviewBookmark(catalog, bookmark);
  const receipt = ledger.receipts.find(item => item.bookmark === bookmark.id);
  const pending = ui.pendingConfirm?.bookmark === bookmark.id ? ui.pendingConfirm : null;
  const accept = button("接纳到书架", () => ui.run(() => {
    const result = ui.session.accept(bookmark.id);
    ui.pendingConfirm = result.stage === "confirm" ? result.confirmation : null;
    return result;
  }), {
    primary: true,
    id: "accept-bookmark",
  });
  return group("split", nav, group("column",
    group("sheet-head",
      group("stack", heading(2, bookmark.label), text(linkLabel(bookmark.link))),
      decisionBadge(review.decision),
    ),
    stats([
      ["发行期", bookmark.generation],
      ["候选落点", review.candidates.length],
      ["名称凭据", review.evidence.length],
      ["认领号", receipt?.serial ?? "—"],
    ]),
    panel("接纳核对",
      text(scopeLabel(bookmark.scope)),
      text(decisionText(review.decision)),
      group("controls", accept),
      folded("查看候选目的地", candidateTable(review)),
      folded("查看名称凭据", bookmarkNotes(review)),
    ),
    confirmPane(ui, pending, receipt),
    receiptPane(ui, receipt),
    openedPage(ui, bookmark.id),
  ));
}
