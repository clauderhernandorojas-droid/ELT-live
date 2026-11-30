const fs = require('fs');

const hostContent = fs.readFileSync('host.html', 'utf8');
const studentContent = fs.readFileSync('student.html', 'utf8');

console.log('host has renderStudentsDashboard?', hostContent.includes('function renderStudentsDashboard() {'));
console.log('host has kind === snapshot fields loop?', hostContent.includes("if (Array.isArray(data.fields)) {\n          data.fields.forEach(f => {"));
console.log('student has emitStudentLiveMirror field?', studentContent.includes("emitStudentLiveMirror('field', {"));
console.log('student has formEls.forEach in sendStudentLiveMirrorSnapshot?', studentContent.includes("const formEls = Array.from(doc.querySelectorAll('input, textarea, select, [contenteditable=\"true\"]'));"));
