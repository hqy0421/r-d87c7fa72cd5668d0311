import { shelfInspection } from "./inspection.js";
import { reasonLabel } from "../policy/decision.js";
import { destinationId } from "../registry/links.js";
import { element, folded, group, heading, panel, stats, status, table, text, token } from "../desk/elements.js";

function proofTable(proofs) {
  const labels = { missing: "当前无此凭据", retained: "仍对应原页面", changed: "对应另一页面" };
  return table(["凭据", "当前对应", "复查"], proofs.map(proof => [
    token(proof.id), proof.row ? token(proof.row.route) : "—", labels[proof.status],
  ]), "认领时直接指定页面，无名称凭据");
}

function ledgerPane(grouped) {
  const rows = grouped.rows.map(row => {
    const opening = row.opening;
    const note = row.status === "name-changed" ? "可打开原页面，旧称含义已变化"
      : row.status === "current" ? "原页面可用"
      : opening.decision.reasons.map(reasonLabel).join("、");
    const receipt = row.receipt;
    const historyRows = (receipt.history ?? []).map((claim, index) => [
      index + 1,
      token(destinationId(claim.destination)),
      claim.revision,
      claim.serial,
    ]);
    historyRows.push([historyRows.length + 1,
      group("stack", token(destinationId(receipt.destination)), status("当前", true)),
      receipt.revision, receipt.serial]);
    const history = folded("查前后认领（" + historyRows.length + " 次）",
      table(["次序", "认领去处", "登记册", "认领号"], historyRows, "没有改收沿革"));
    return [
      group("stack", element("strong", "", row.receipt.label), token(row.pinned)),
      row.receipt.serial,
      status(note, opening.opened),
      row.current ?? row.original.reasons.map(reasonLabel).join("、"),
      group("column", folded("查名称凭据", proofTable(row.proofs)), history),
    ];
  });
  return panel(grouped.id,
    text("当前可复开 " + (grouped.usable + grouped.changed) + " 条，受限 " + grouped.held + " 条"),
    table(["原目的地", "认领号", "当前打开状态", "旧称现在的去向", "凭据"], rows, "本分册尚无认领"));
}

export function shelfReviewView(ui) {
  const review = shelfInspection(ui.session.catalog, ui.session.state.history);
  const sections = review.groups.map(ledgerPane);
  if (!sections.length) sections.push(panel("认领记录", text("完成历史书簿接纳后开始复查。", "empty")));
  return group("column",
    group("sheet-head", group("stack", heading(2, "认领记录复查"),
      text("核对书架所保留的目的地和当前登记凭据。"))),
    stats([
      ["可用且含义相同", review.usable],
      ["可用但旧称变化", review.changed],
      ["当前受限", review.held],
      ["涉及分册", review.groups.length],
    ]),
    ...sections,
  );
}
