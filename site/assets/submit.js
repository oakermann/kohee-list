// Cafe reports and error reports — no login; sent with this browser's token (client_id).
import { $, clientId, postJson } from "./common.js";

function checkedCategories() {
  return [...document.querySelectorAll('input[name="cat"]:checked')].map(
    (input) => input.value,
  );
}

function clear(ids) {
  ids.forEach((id) => {
    $(id).value = "";
  });
}

// The button is disabled while its request runs, so two or three fast clicks send one report.
async function send(btnId, msgId, path, payload, doneText, fieldIds) {
  const btn = $(btnId);
  if (btn.disabled) return false;
  // Buttons are type=button, so the fields' `required` only works through this (else the server gets empty reports).
  if (!fieldIds.every((id) => $(id).reportValidity())) return false;
  btn.disabled = true;
  $(msgId).textContent = "보내는 중...";
  try {
    await postJson(path, { ...payload, client_id: clientId() });
    $(msgId).textContent = doneText;
    clear(fieldIds);
    return true;
  } catch (error) {
    $(msgId).textContent = error.message;
    return false;
  } finally {
    btn.disabled = false;
  }
}

$("submit-btn").addEventListener("click", async () => {
  const sent = await send(
    "submit-btn",
    "msg",
    "/submit",
    {
      name: $("name").value,
      address: $("address").value,
      desc: $("desc").value,
      reason: $("reason").value,
      category: checkedCategories(),
    },
    "제보를 받았습니다. 운영진이 확인한 뒤 사이트에 올립니다.",
    ["name", "address", "desc", "reason"],
  );
  if (!sent) return;
  document.querySelectorAll('input[name="cat"]').forEach((input) => {
    input.checked = false;
  });
});

$("error-submit-btn").addEventListener("click", () =>
  send(
    "error-submit-btn",
    "error-msg",
    "/error-report",
    {
      title: $("error-title").value,
      page: $("error-page").value,
      content: $("error-content").value,
    },
    "오류 제보를 받았습니다. 답변은 '찜·내 제보'에서 볼 수 있습니다.",
    ["error-title", "error-page", "error-content"],
  ),
);
