"use strict";

const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
}[char]));

async function api(url, options = {}) {
    const headers = options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json", ...(options.headers || {}) };
    const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "The operation could not be completed.");
    return data;
}

async function upload(file) {
    if (!file) return "";
    const form = new FormData();
    form.append("file", file);
    return (await api("/api/admin/website/upload", { method: "POST", body: form })).url;
}

const definitions = {
    pages: ["title", "slug"],
    notices: ["title", "category"],
    staff: ["name", "designation"],
    gallery: ["title", "category"],
    routines: ["title", "class_name"],
    downloads: ["title", "category"],
    menu: ["label", "url"]
};

// Every editable field is included so one Edit action can update both Bangla
// and English text, links, files, ordering and publication settings.
const editableFields = {
    pages: ["slug", "title", "title_en", "content", "content_en", "active", "sort_order"],
    notices: ["title", "title_en", "category", "category_en", "body", "body_en", "attachment_url", "published"],
    staff: ["name", "name_en", "designation", "designation_en", "department", "department_en", "phone", "photo_url", "sort_order", "active"],
    gallery: ["title", "title_en", "image_url", "category", "category_en", "sort_order"],
    routines: ["title", "title_en", "class_name", "class_name_en", "file_url"],
    downloads: ["title", "title_en", "category", "category_en", "file_url"],
    menu: ["label", "label_en", "url", "sort_order", "open_new_tab", "active"]
};

const fieldLabels = {
    slug: "Page Slug", title: "Title (Bangla)", title_en: "Title (English)",
    content: "Details (Bangla)", content_en: "Details (English)",
    active: "Active (true/false)", sort_order: "Display Order",
    category: "Category (Bangla)", category_en: "Category (English)",
    body: "Details (Bangla)", body_en: "Details (English)",
    attachment_url: "Attachment URL (image/PDF)", published: "Published (true/false)",
    name: "Name (Bangla)", name_en: "Name (English)",
    designation: "Designation (Bangla)", designation_en: "Designation (English)",
    department: "Department (Bangla)", department_en: "Department (English)",
    phone: "Phone", photo_url: "Photo URL", image_url: "Image URL",
    class_name: "Class (Bangla)", class_name_en: "Class (English)", file_url: "File URL",
    label: "Menu Label (Bangla)", label_en: "Menu Label (English)",
    url: "Link / URL", open_new_tab: "Open in New Tab (true/false)"
};

function renderItems(key, items) {
    const list = $("#list-" + key);
    list.innerHTML = items.map((item) => {
        const title = item.title || item.name || item.slug || item.label;
        const detail = item.designation || item.category || item.class_name || item.body ||
            item.content || item.file_url || item.url || (key === "notices" ? item.attachment_url : "") || "";
        return '<article class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 py-3">' +
            '<div class="min-w-0"><b class="text-sm text-slate-900">' + esc(title) + '</b><p class="mt-1 break-words text-xs text-slate-500">' +
            esc(detail) + "</p></div><div class=\"flex flex-wrap gap-2\">" +
            '<button class="btn-secondary btn-sm" data-edit="' + key + '" data-id="' + esc(item.id) + '">Edit</button>' +
            '<button class="btn-danger btn-sm" data-delete="' + key + '" data-id="' + esc(item.id) + '">Delete</button></div></article>';
    }).join("") || '<p class="py-4 text-sm text-slate-400">No information available.</p>';
}

function renderAdmissions(admissions, summary) {
    const stats = [
        ["Total Applications", summary.total, "bg-brand-100 text-brand-700"],
        ["Pending", summary.pending, "bg-amber-100 text-amber-700"],
        ["Reviewed", summary.reviewed, "bg-violet-100 text-violet-700"],
        ["Accepted", summary.accepted, "bg-emerald-100 text-emerald-700"],
        ["Rejected", summary.rejected, "bg-red-100 text-red-700"]
    ];
    $("#admission-summary").innerHTML = stats.map(([label, count, tone]) =>
        '<article class="card flex items-center gap-3 !p-4"><div class="flex h-10 w-10 items-center justify-center rounded-xl ' +
        tone + '">' + App.icon("users", "h-5 w-5") + '</div><div><p class="text-xs font-semibold text-slate-500">' +
        label + '</p><p class="text-2xl font-bold text-slate-900">' + esc(count) + "</p></div></article>"
    ).join("");

    const statusLabels = { Pending: "Pending", Reviewed: "Reviewed", Accepted: "Accepted", Rejected: "Rejected" };
    $("#list-admissions").innerHTML = admissions.map((item) =>
        "<tr><td>" + esc(item.application_no || String(item.id).padStart(6, "0")) + '</td><td class="font-semibold text-slate-900">' + esc(item.student_name) +
        (item.student_name_en ? '<small class="block text-slate-500">' + esc(item.student_name_en) + '</small>' : "") +
        "</td><td>" + esc([item.father_name, item.mother_name].filter(Boolean).join(" / ") || item.guardian_name) + "</td><td>" + esc(item.class_name) + "</td><td>" +
        esc(item.phone) + "</td><td>" + esc(App.fmtDate(item.created_at)) + '</td><td><select class="input min-w-32" data-admission="' +
        esc(item.id) + '">' + Object.entries(statusLabels).map(([status, label]) =>
            '<option value="' + status + '"' + (item.status === status ? " selected" : "") + ">" + label + "</option>"
        ).join("") + "</select></td></tr>"
    ).join("") || '<tr><td colspan="7" class="px-3 py-10 text-center text-sm text-slate-400">No admission applications have been submitted yet.</td></tr>';
}

async function refresh() {
    const [siteResponse, admissionsResponse, summaryResponse] = await Promise.all([
        api("/api/admin/website/data"),
        api("/api/admin/website/admissions"),
        api("/api/admin/website/admissions/summary")
    ]);
    const data = siteResponse.data;

    for (const key of Object.keys(definitions)) {
        const table = key === "menu" ? "site_menu_links" : "site_" + key;
        renderItems(key, data[table] || []);
    }

    renderAdmissions(admissionsResponse.items || [], summaryResponse.summary || {});

    $("#list-messages").innerHTML = (data.site_messages || []).map((item) =>
        '<article class="border-t border-slate-100 py-3"><div class="flex flex-wrap items-start justify-between gap-3"><div>' +
        '<b class="text-sm text-slate-900">' + esc(item.subject || item.name) + '</b><p class="mt-1 text-xs text-slate-500">' +
        esc(item.name) + " · " + esc(item.phone) + " · " + esc(item.email) + '</p><p class="mt-2 text-sm text-slate-700">' +
        esc(item.message) + '</p></div><button class="btn-secondary btn-sm" data-read="' + esc(item.id) + '">Mark as Read</button></div></article>'
    ).join("") || '<p class="py-4 text-sm text-slate-400">No messages available.</p>';

    const settingsForm = $("#settingsForm");
    for (const setting of data.site_settings || []) {
        const field = Array.from(settingsForm.elements).find((element) => element.name === setting.key);
        if (field && field.type !== "file") field.value = setting.value || "";
    }
    const admissionPhoto = (data.site_settings || []).find((item) => item.key === "admission_section_image_url");
    const admissionPhotoPreview = $("#admissionSectionPhotoPreview");
    const admissionPhotoUrl = admissionPhoto && admissionPhoto.value ? admissionPhoto.value : "";
    if (admissionPhotoPreview && !settingsForm.elements.admission_section_image_file.files.length) {
        admissionPhotoPreview.src = admissionPhotoUrl;
        admissionPhotoPreview.classList.toggle("hidden", !admissionPhotoUrl);
    }
    const admissionOpenField = settingsForm.elements.admission_open;
    if (admissionOpenField && !admissionOpenField.value) admissionOpenField.value = "true";
    const savedPhoto = (data.site_settings || []).find((item) => item.key === "principal_photo_url");
    const photoPreview = $("#principalPhotoPreview");
    const photoUrl = savedPhoto && savedPhoto.value ? savedPhoto.value : "";
    if (photoPreview && !settingsForm.elements.principal_photo_file.files.length) {
        photoPreview.src = photoUrl;
        photoPreview.classList.toggle("hidden", !photoUrl);
    }
}

$("#settingsForm").elements.principal_photo_file.addEventListener("change", (event) => {
    const preview = $("#principalPhotoPreview");
    const file = event.currentTarget.files[0];
    if (!preview) return;
    if (!file) return;
    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
});

$("#settingsForm").elements.admission_section_image_file.addEventListener("change", (event) => {
    const preview = $("#admissionSectionPhotoPreview");
    const file = event.currentTarget.files[0];
    if (!preview || !file) return;
    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
});
$("#removeAdmissionSectionPhoto").addEventListener("click", () => {
    const form = $("#settingsForm");
    form.elements.admission_section_image_url.value = "";
    form.elements.admission_section_image_file.value = "";
    const preview = $("#admissionSectionPhotoPreview");
    preview.removeAttribute("src");
    preview.classList.add("hidden");
});

$("#settingsForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = $("#settingsMsg");
    const data = Object.fromEntries(new FormData(form));
    try {
        data.logo_url = await upload(form.elements.logo_file.files[0]) || data.logo_url || "";
        data.hero_image_url = await upload(form.elements.hero_file.files[0]) || data.hero_image_url || "";
        data.principal_photo_url = await upload(form.elements.principal_photo_file.files[0]) || data.principal_photo_url || "";
        data.admission_section_image_url = await upload(form.elements.admission_section_image_file.files[0]) || data.admission_section_image_url || "";
        delete data.logo_file;
        delete data.hero_file;
        delete data.principal_photo_file;
        delete data.admission_section_image_file;
        const result = await api("/api/admin/website/settings", {
            method: "PUT",
            body: JSON.stringify(data)
        });
        message.textContent = result.message;
        await refresh();
    } catch (error) {
        message.textContent = error.message;
    }
});

document.querySelectorAll("form[data-resource]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const data = Object.fromEntries(new FormData(form));
            for (const [field, target] of Object.entries({
                attachment_file: "attachment_url",
                photo_file: "photo_url",
                image_file: "image_url",
                document_file: "file_url"
            })) {
                const input = form.elements.namedItem(field);
                if (input && input.files[0]) data[target] = await upload(input.files[0]);
                delete data[field];
            }
            form.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
                data[checkbox.name] = checkbox.checked;
            });
            await api("/api/admin/website/" + form.dataset.resource, {
                method: "POST",
                body: JSON.stringify(data)
            });
            form.reset();
            await refresh();
            $("#globalMsg").textContent = "Information saved successfully.";
        } catch (error) {
            $("#globalMsg").textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
});

document.addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit]");
    if (editButton) {
        const key = editButton.dataset.edit;
        try {
            const list = await api("/api/admin/website/" + key);
            const item = (list.items || []).find((row) => String(row.id) === editButton.dataset.id);
            if (!item) throw new Error("Record not found");

            const data = {};
            for (const field of (editableFields[key] || [])) {
                const current = item[field];
                const label = fieldLabels[field] || field;
                const initial = typeof current === "boolean" ? String(current) : (current ?? "");
                const value = prompt(label + "\\n(Leave blank to clear this field.)", initial);
                if (value === null) return;
                if (typeof current === "boolean") {
                    const normalized = value.trim().toLowerCase();
                    data[field] = ["true", "1", "yes", "on"].includes(normalized);
                } else if (field === "sort_order") {
                    data[field] = value.trim() === "" ? 0 : Number(value);
                    if (!Number.isFinite(data[field])) throw new Error("Display Order must be a valid number.");
                } else {
                    data[field] = value;
                }
            }

            await api("/api/admin/website/" + key + "/" + editButton.dataset.id, {
                method: "PUT",
                body: JSON.stringify(data)
            });
            await refresh();
            $("#globalMsg").textContent = "Information updated successfully.";
        } catch (error) {
            alert(error.message);
        }
        return;
    }

    const deleteButton = event.target.closest("[data-delete]");
    if (deleteButton && await App.confirm("Delete Information", "Are you sure you want to permanently delete this information?", {
        danger: true,
        confirmText: "Delete"
    })) {
        try {
            await api("/api/admin/website/" + deleteButton.dataset.delete + "/" + deleteButton.dataset.id, {
                method: "DELETE"
            });
            await refresh();
        } catch (error) {
            $("#globalMsg").textContent = error.message;
        }
        return;
    }

    const readButton = event.target.closest("[data-read]");
    if (readButton) {
        try {
            await api("/api/admin/website/messages/" + readButton.dataset.read + "/read", {
                method: "PUT",
                body: "{}"
            });
            await refresh();
        } catch (error) {
            $("#globalMsg").textContent = error.message;
        }
    }
});

document.addEventListener("change", async (event) => {
    const select = event.target.closest("[data-admission]");
    if (!select) return;
    try {
        await api("/api/admin/website/admissions/" + select.dataset.admission, {
            method: "PUT",
            body: JSON.stringify({ status: select.value })
        });
        await refresh();
    } catch (error) {
        $("#globalMsg").textContent = error.message;
        await refresh().catch(() => {});
    }
});

App.shell("website").then((user) => {
    if (user) return refresh().catch((error) => { $("#globalMsg").textContent = error.message; });
});
