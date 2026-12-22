// The slider between the terminal and the app
const compare = document.querySelector(".compare"), slider = compare.querySelector("input")
slider.addEventListener("input", () => { compare.style.setProperty("--at", `${slider.value}%`); slider.setAttribute("aria-valuetext", `${slider.value}% terminal`) })

// Offer the file for this computer first. Every other file is in the table.
const agent = navigator.userAgent, os = /Android|iPhone|iPad/.test(agent) ? "" : /Windows/.test(agent) ? "windows" : /Mac/.test(agent) ? "mac" : /Linux|X11/.test(agent) ? "linux" : ""
const row = os && document.querySelector(`tr[data-os="${os}"]`)
if (row) {
  const get = document.getElementById("get")
  row.classList.add("here")
  get.textContent = `Download for ${{ windows: "Windows", mac: "macOS", linux: "Linux" }[os]}`
  // A browser on a Mac does not say which processor it has, so there the table has to answer.
  if (os !== "mac") get.href = row.querySelector("[data-main]").href
}
