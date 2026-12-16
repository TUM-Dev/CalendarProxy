const hiddenCourses = new Set();
let originalLink = null;
let coursesLoaded = false;
let courseRequest = 0;

const BUTTON_LABEL = "Generate & Copy";

function setStatus(message, tone /* error | ok | undefined */) {
    const status = document.getElementById("linkStatus");
    status.textContent = message || "";
    if (tone) status.dataset.tone = tone;
    else delete status.dataset.tone;
}

function getAndCheckCalLink() {
    const input = document.getElementById("tumCalLink");
    input.removeAttribute("aria-invalid");
    let value = input.value.trim();
    if (originalLink !== null) {
        value = originalLink;
    }
    if (!value.match(/https:\/\/campus\.tum\.de\/tumonlinej\/.{2}\/termin\/ical\?(pStud|pPers)=[0-9,A-Z]*&pToken=[0-9,A-Z]*/i)
        && !value.match(/https:\/\/cal\.tum\.(app|sexy)\/\?(pStud|pPers)=[0-9,A-Z]*&pToken=[0-9,A-Z]*/i)) {
        if (value !== "") input.setAttribute("aria-invalid", "true");
        return undefined;
    }

    return value;
}

function setCopyButton(state /* copied | reset */) {
    const btn = document.getElementById("generateLinkBtn");
    if (state === "copied") {
        btn.dataset.state = "copied";
        btn.textContent = "Copied!";
    } else {
        delete btn.dataset.state;
        btn.textContent = BUTTON_LABEL;
    }
}

async function generateLink() {
    const calLink = getAndCheckCalLink();
    if (!calLink) {
        setStatus("That doesn't look like a TUMonline calendar link. It should start with https://campus.tum.de/tumonlinej/ and contain pStud (or pPers) and pToken.", "error");
        document.getElementById("tumCalLink").focus();
        return;
    }

    const adjustedLink = new URL(calLink.replace(/https:\/\/campus.tum.de\/tumonlinej\/.{2}\/termin\/ical/i, "https://cal.tum.app").replace("\t", ""));

    // add course hide option. Once the course list has loaded it is the source of truth,
    // so hide params from a pasted cal.tum.app link are replaced instead of duplicated.
    const queryParams = new URLSearchParams(adjustedLink.search);
    if (coursesLoaded) queryParams.delete("hide");
    for (const courseName of hiddenCourses) {
        queryParams.append("hide", courseName);
    }

    adjustedLink.search = queryParams;
    const link = adjustedLink.toString();

    originalLink = calLink;
    document.getElementById("tumCalLink").value = link;

    if (await copyToClipboard(link)) {
        setCopyButton("copied");
        setStatus("Copied to your clipboard. Now subscribe to it in your calendar app.", "ok");
        showToast("Link copied");
    } else {
        setStatus("Your clean link is in the field above. Copy it from there.", "ok");
        document.getElementById("tumCalLink").select();
    }
}

function reloadCourses() {
    originalLink = null;
    coursesLoaded = false;
    hiddenCourses.clear();
    const request = ++courseRequest;
    setCopyButton("reset");
    setStatus("");
    const calLink = getAndCheckCalLink();
    if (!calLink) {
        document.getElementById("courseAdjustDiv").hidden = true;
        return;
    }

    // includes pStud and pToken
    const queryParams = new URLSearchParams(new URL(calLink).search);
    const url = new URL("api/courses", window.location.origin);
    url.search = queryParams;

    setStatus("Looking up your courses...");
    fetch(url)
        .then(response => {
            if (response.ok) {
                return response.json();
            }

            throw new Error(`Failed to fetch courses: ${response.status}`);
        })
        .then(courses => {
            if (request !== courseRequest) return; // a newer link was entered meanwhile
            renderCourses(courses);
            coursesLoaded = true;
            const n = Object.keys(courses).length;
            setStatus(n > 0 ? `Found ${n} course${n === 1 ? "" : "s"}. Pick the ones you want below, then press ${BUTTON_LABEL}.` : "");
        })
        .catch(err => {
            if (request !== courseRequest) return;
            console.log(err);
            setStatus("Couldn't load your courses. You can still generate the link.");
            document.getElementById("courseAdjustDiv").hidden = true;
        });
}

function renderCourses(courses) {
    // add a checkbox for each course in courseAdjustList
    const courseAdjustList = document.getElementById("courseAdjustList");
    courseAdjustList.replaceChildren();
    hiddenCourses.clear();

    for (const [key, course] of Object.entries(courses)) {
        const li = document.createElement("li");
        const label = document.createElement("label");
        label.className = "course";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = !course.hide;
        if (course.hide) hiddenCourses.add(key);
        input.onchange = () => {
            if (input.checked) {
                hiddenCourses.delete(key);
            } else {
                hiddenCourses.add(key);
            }
            updateCourseCount();
            setCopyButton("reset");
            setStatus("");
        };
        const name = document.createElement("span");
        name.className = "course-name";
        name.textContent = course.summary;
        label.append(input, name);
        li.appendChild(label);
        courseAdjustList.appendChild(li);
    }

    updateCourseCount();
    // enable/disable course adjustment section depending on whether courses were found
    document.getElementById("courseAdjustDiv").hidden = Object.keys(courses).length === 0;
}

function updateCourseCount() {
    const total = document.querySelectorAll("#courseAdjustList input").length;
    const shown = total - hiddenCourses.size;
    document.getElementById("courseCount").textContent = `${shown} of ${total} shown`;
}

async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (e) {
        // Fallback for browsers without the async clipboard API
        const dummy = document.createElement("textarea");
        dummy.value = text;
        document.body.appendChild(dummy);
        dummy.select();
        let ok = false;
        try { ok = document.execCommand("copy"); } catch (e2) {}
        document.body.removeChild(dummy);
        return ok;
    }
}

let toastTimer;
function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2500);
}

// Theme toggle: cycles dark -> light -> auto (follow the system), and remembers the choice.
// The inline script in the page head sets data-mode (and data-theme) before first paint.
function initThemeToggle() {
    const root = document.documentElement;
    const button = document.getElementById("theme-toggle");
    const modes = ["dark", "light", "auto"];
    const labels = {
        dark: "Theme: dark. Switch to light",
        light: "Theme: light. Switch to auto",
        auto: "Theme: auto, follows your system. Switch to dark",
    };

    function apply(mode) {
        root.dataset.mode = mode;
        if (mode === "auto") delete root.dataset.theme;
        else root.dataset.theme = mode;
        button.setAttribute("aria-label", labels[mode]);
        button.title = labels[mode];
    }

    button.addEventListener("click", () => {
        const next = modes[(modes.indexOf(root.dataset.mode) + 1) % modes.length];
        try {
            if (next === "auto") localStorage.removeItem("theme");
            else localStorage.setItem("theme", next);
        } catch (e) {}
        apply(next);
    });
    apply(modes.includes(root.dataset.mode) ? root.dataset.mode : "auto");
}

document.addEventListener("DOMContentLoaded", () => {
    initThemeToggle();
    document.getElementById("tumCalLink").addEventListener("input", reloadCourses);
    document.getElementById("linkForm").addEventListener("submit", event => {
        event.preventDefault();
        generateLink();
    });
});
