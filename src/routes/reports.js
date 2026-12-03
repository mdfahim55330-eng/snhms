"use strict";

const express = require("express");
const ExcelJS = require("exceljs");
const db = require("../db");
const config = require("../config");
const { getExamReport, buildStatistics } = require("../services/reports");
const { buildResultData } = require("../services/results");
const pdf = require("../services/pdf");
const verify = require("../services/verify");
const { httpError } = require("../utils");

const router = express.Router();

function readScope(query) {
    const class_name = String(query.class_name || "").trim();
    const exam_name = String(query.exam_name || "").trim();
    const exam_year = Number(query.exam_year);
    if (!class_name || !exam_name || !query.exam_year ||
        !Number.isInteger(exam_year) || exam_year < 2000 || exam_year > 2100) {
        throw httpError(400, "Class, Exam Name and a valid Exam Year are required.");
    }
    return { class_name, exam_name, exam_year };
}

// Available class / exam / year combinations for the report selector.
router.get("/reports/options", async (req, res) => {
    const options = await db.all(
        `SELECT
            class_name,
            exam_name,
            exam_year,
            COUNT(*)::int AS students,
            COUNT(*) FILTER (WHERE status = 'published')::int AS published
         FROM students
         GROUP BY class_name, exam_name, exam_year
         ORDER BY exam_year DESC, class_name ASC, exam_name ASC`
    );
    res.json({ success: true, options });
});

// Merit list uses the same Pass-only position formula as every other report.
router.get("/reports/merit", async (req, res) => {
    const report = await getExamReport(readScope(req.query));
    const students = report.students.map(({ guardian_phone, ...student }) => student);
    res.json({ success: true, meta: report.meta, subjects: report.subjects, students });
});

// Complete tabulation data, including school heading and each subject's marks.
router.get("/reports/tabulation", async (req, res) => {
    const report = await getExamReport(readScope(req.query));
    res.json({
        success: true,
        school: config.school,
        meta: report.meta,
        subjects: report.subjects,
        students: report.students.map(({ guardian_phone, ...student }) => student)
    });
});

// Download one combined PDF containing a separate A4 marksheet for every student
// in the selected class, exam and year. This route is mounted under /api/admin,
// so the existing staff login middleware protects the document.
router.get("/reports/marksheets.pdf", async (req, res) => {
    const scope = readScope(req.query);
    // Use the same calculated position order as the Merit List / All Results report.
    // This keeps the combined PDF in rank order rather than roll-number order.
    const report = await getExamReport(scope);
    const studentRows = await db.all(
        `SELECT id, name, roll, registration, class_name, group_name, exam_name,
                exam_year, institute_name, eiin, status
         FROM students
         WHERE class_name = ? AND exam_name = ? AND exam_year = ?`,
        [scope.class_name, scope.exam_name, scope.exam_year]
    );
    const studentById = new Map(studentRows.map((student) => [Number(student.id), student]));
    const students = report.students
        .map((rankedStudent) => studentById.get(Number(rankedStudent.id)))
        .filter(Boolean);

    if (students.length === 0) {
        throw httpError(404, "No students were found for the selected class, exam and year.");
    }

    const safePart = (value) => String(value || "")
        .normalize("NFKD")
        .replace(/[^A-Za-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 50) || "report";
    const filename = `all-marksheets-${safePart(scope.class_name)}-${safePart(scope.exam_name)}-${scope.exam_year}.pdf`;

    const doc = pdf.createDocument(`All Marksheets - ${scope.class_name} - ${scope.exam_name} ${scope.exam_year}`);
    doc.on("error", (error) => {
        console.error("All-marksheets PDF stream error:", error);
        if (!res.headersSent) res.status(500).end("Could not generate the PDF.");
        else res.destroy(error);
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    doc.pipe(res);

    try {
        for (const student of students) {
            const data = await buildResultData(student);
            const qrBuffer = await verify.qrBuffer(verify.verifyUrl(req, student.id));
            pdf.drawMarksheet(doc, data, {
                qrBuffer,
                draft: student.status !== "published"
            });
        }
        doc.end();
    } catch (error) {
        console.error("Could not build all-marksheets PDF:", error);
        if (!res.headersSent) {
            doc.destroy();
            throw error;
        }
        doc.destroy(error);
    }
});

// Export the selected All Results report as CSV or Excel.
function filterExportStudents(report, query) {
    const status = String(query.status || "").trim();
    const search = String(query.search || "").trim().toLowerCase();
    let students = report.students;
    if (status) students = students.filter((s) => s.status === status);
    if (search) {
        students = students.filter((s) =>
            [s.name, s.roll, s.registration, s.guardian_phone].some((value) => String(value || "").toLowerCase().includes(search))
        );
    }
    return students;
}

function exportColumns(report) {
    return [
        { header: "Position", key: "position", width: 12 },
        { header: "Roll", key: "roll", width: 14 },
        { header: "Name", key: "name", width: 28 },
        { header: "Class", key: "class_name", width: 14 },
        { header: "Exam", key: "exam_name", width: 20 },
        { header: "Year", key: "exam_year", width: 10 },
        { header: "Group", key: "group_name", width: 14 },
        { header: "Guardian Phone", key: "guardian_phone", width: 20 },
        ...report.subjects.map((subject) => ({
            header: subject.not_held ? subject.subject_name + " (N/A)" : subject.subject_name,
            key: "subject_" + subject.id,
            width: 16
        })),
        { header: "Total Marks", key: "total_marks", width: 14 },
        { header: "Full Marks", key: "total_full_marks", width: 14 },
        { header: "GPA", key: "final_gpa", width: 10 },
        { header: "Grade", key: "final_grade", width: 10 },
        { header: "Result", key: "result_status", width: 12 },
        { header: "Status", key: "status", width: 14 }
    ];
}

function exportRow(student, report) {
    const row = {
        position: student.position == null ? "-" : student.position,
        roll: student.roll,
        name: student.name,
        class_name: report.meta.class_name,
        exam_name: report.meta.exam_name,
        exam_year: report.meta.exam_year,
        group_name: student.group_name,
        guardian_phone: student.guardian_phone || "",
        total_marks: student.total_marks,
        total_full_marks: student.total_full_marks,
        final_gpa: student.final_gpa,
        final_grade: student.final_grade,
        result_status: student.result_status,
        status: student.status
    };
    report.subjects.forEach((subject) => {
        row["subject_" + subject.id] = student.marks[subject.id] === undefined ? "" : student.marks[subject.id];
    });
    return row;
}

function exportFilename(scope, extension) {
    const safe = (value) => String(value || "").normalize("NFKD")
        .replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "report";
    return "all-results-" + safe(scope.class_name) + "-" + safe(scope.exam_name) + "-" + scope.exam_year + "." + extension;
}

router.get("/export/results.csv", async (req, res) => {
    const scope = readScope(req.query);
    const report = await getExamReport(scope);
    const students = filterExportStudents(report, req.query);
    if (students.length === 0) throw httpError(404, "No results found for the selected filters.");

    const columns = exportColumns(report);
    const escapeCsv = (value) => {
        const text = String(value === null || value === undefined ? "" : value);
        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    };
    const lines = [
        columns.map((column) => escapeCsv(column.header)).join(","),
        ...students.map((student) => {
            const row = exportRow(student, report);
            return columns.map((column) => escapeCsv(row[column.key])).join(",");
        })
    ];
    const csv = "\uFEFF" + lines.join("\r\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="' + exportFilename(scope, "csv") + '"');
    res.setHeader("Cache-Control", "private, no-store");
    res.send(csv);
});

router.get("/export/results.xlsx", async (req, res) => {
    const scope = readScope(req.query);
    const report = await getExamReport(scope);
    const students = filterExportStudents(report, req.query);
    if (students.length === 0) throw httpError(404, "No results found for the selected filters.");

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "School Result System";
    workbook.subject = "All student results";
    workbook.title = "All Results - " + scope.class_name + " - " + scope.exam_name + " " + scope.exam_year;
    const sheet = workbook.addWorksheet("All Results");
    sheet.columns = exportColumns(report);
    sheet.addRows(students.map((student) => exportRow(student, report)));
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="' + exportFilename(scope, "xlsx") + '"');
    res.setHeader("Cache-Control", "private, no-store");
    res.send(Buffer.from(buffer));
});

// Summary, grade distribution, group performance and subject-wise statistics.
router.get("/reports/statistics", async (req, res) => {
    const report = await getExamReport(readScope(req.query));
    res.json({ success: true, ...buildStatistics(report) });
});

module.exports = router;
