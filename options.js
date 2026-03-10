document.addEventListener("DOMContentLoaded", () => {
  const modifierSelect = document.getElementById("queue-modifier");
  const saveBtn = document.getElementById("save-btn");
  const status = document.getElementById("status");

  // Load saved settings
  chrome.storage.sync.get({ queueModifier: "" }, (data) => {
    modifierSelect.value = data.queueModifier || "";
  });

  // Save
  saveBtn.addEventListener("click", () => {
    const queueModifier = modifierSelect.value;

    chrome.storage.sync.set({ queueModifier }, () => {
      status.textContent = "Saved!";
      setTimeout(() => {
        status.textContent = "";
      }, 2000);
    });
  });
});
