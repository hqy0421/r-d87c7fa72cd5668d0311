import { readBookmark, readReceipt, readClaim } from "./ledger.js";
import { contextFor } from "../policy/scope.js";
import { inspectLink } from "../policy/decision.js";
import { destinationId } from "../registry/links.js";
import { nextSerial } from "../registry/fields.js";

export function reviewBookmark(catalog, raw) {
  const bookmark = readBookmark(raw);
  const context = contextFor("shelf", bookmark.scope);
  const decision = inspectLink(catalog, bookmark.link, context);
  return {
    bookmark,
    decision,
    evidence: decision.evidence.map(id => catalog.data.names.find(row => row.id === id)),
    candidates: decision.candidates.map(id => catalog.get(id)),
  };
}

function buildReceipt(bookmark, decision, serial) {
  return readReceipt({
    bookmark: bookmark.id,
    serial,
    ledger: bookmark.ledger,
    generation: bookmark.generation,
    label: bookmark.label,
    request: bookmark.link,
    destination: decision.destination,
    scope: bookmark.scope,
    revision: decision.revision,
    evidence: decision.evidence,
  });
}

// 复核一次接纳：新书签直接建记录；已认领书签按当前登记册判断复用还是需要确认改收。
export function admitBookmark(catalog, raw, receipts) {
  const review = reviewBookmark(catalog, raw);
  const bookmark = review.bookmark;
  if (!review.decision.allowed) {
    return { ok: false, review, receipt: null, stage: "held", confirmation: null };
  }
  const previous = receipts.find(row => row.bookmark === bookmark.id);
  if (!previous) {
    const receipt = buildReceipt(bookmark, review.decision, nextSerial(receipts, "serial"));
    return { ok: true, review, receipt, reused: false, stage: "accepted", confirmation: null };
  }
  const currentId = destinationId(review.decision.destination);
  const pinnedId = destinationId(previous.destination);
  if (currentId === pinnedId) {
    return { ok: true, review, receipt: previous, reused: true, stage: "reused", confirmation: null };
  }
  // 当前唯一去处已变化且通过范围核对：不静默改指，要求值班员确认这个具体去处。
  return {
    ok: true,
    review,
    receipt: previous,
    reused: false,
    stage: "confirm",
    confirmation: {
      bookmark: bookmark.id,
      destination: review.decision.destination,
      destinationId: currentId,
      revision: review.decision.revision,
      evidence: review.decision.evidence,
    },
  };
}

// 值班员确认改收：按当前登记册重新复核，去处仍是确认的那一个才替换书架记录。
export function confirmAdmission(catalog, raw, receipts, confirmation) {
  const review = reviewBookmark(catalog, raw);
  const bookmark = review.bookmark;
  const previous = receipts.find(row => row.bookmark === bookmark.id);
  if (!previous) {
    return { ok: false, review, receipt: null, stage: "missing", detail: "需要先完成接纳" };
  }
  if (!review.decision.allowed) {
    return { ok: false, review, receipt: previous, stage: "held", detail: "当前复核未通过，保留原书架记录" };
  }
  if (!confirmation || typeof confirmation.destinationId !== "string") {
    return { ok: false, review, receipt: previous, stage: "changed", detail: "缺少需要确认的具体去处，保留原书架记录" };
  }
  const currentId = destinationId(review.decision.destination);
  if (currentId !== confirmation.destinationId) {
    return { ok: false, review, receipt: previous, stage: "changed", detail: "确认的去处已经变化，保留原书架记录" };
  }
  const history = [...(previous.history ?? []), readClaim({
    serial: previous.serial,
    revision: previous.revision,
    destination: previous.destination,
    evidence: previous.evidence,
  })];
  const receipt = buildReceipt(bookmark, review.decision, previous.serial);
  receipt.history = history;
  return { ok: true, review, receipt, reused: false, stage: "rerouted", confirmation: confirmation };
}

export function openReceipt(catalog, raw) {
  const receipt = readReceipt(raw);
  const context = contextFor("shelf", receipt.scope);
  const decision = inspectLink(catalog, receipt.destination, context);
  if (!decision.allowed) {
    return { opened: false, receipt, decision, page: null };
  }
  const route = catalog.get(decision.destination.key);
  const selected = decision.destination.section;
  const sections = selected
    ? route.sections.filter(section => section.id === selected)
    : route.sections;
  return {
    opened: true,
    receipt,
    decision,
    page: {
      id: route.id,
      title: route.title,
      area: route.area,
      section: selected,
      contents: sections.map(section => ({
        id: section.id,
        title: section.title,
        units: section.units,
      })),
    },
  };
}
