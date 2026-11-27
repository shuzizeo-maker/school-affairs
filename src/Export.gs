/**
 * Export.gs — 產生事務紀錄報表與親師溝通紀錄單，匯出為 PDF 或 Word。
 */

var EXPORT_FOLDER = '教師工作台匯出';

function periodText_(from, to) {
  if (!from && !to) return '全部';
  return (from || '最早') + ' ~ ' + (to || '最新');
}

function statusText_(r) {
  return r.status === 'followup' ? '追蹤中（' + r.followUpDate + '）' : '已結案';
}

function commonHeader_(profile, unit, student, from, to) {
  var lines = [];
  if (profile && profile.school) lines.push('學校：' + profile.school);
  lines.push('班級：' + unit.name);
  lines.push(student ? '學生：' + student.seat + ' 號 ' + student.name : '對象：全班');
  lines.push('期間：' + periodText_(from, to));
  return lines;
}

function inPeriod_(r, from, to) {
  return (!from || r.date >= from) && (!to || r.date <= to);
}

function byDateAsc_(a, b) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt < b.createdAt ? -1 : 1);
}

/** 事務紀錄報表的版面資料（records 需已附 tagName、studentNames）。 */
function buildRecordReportModel(o) {
  var recs = o.records.filter(function (r) { return inPeriod_(r, o.from, o.to); }).slice().sort(byDateAsc_);
  var header = commonHeader_(o.profile, o.unit, o.student, o.from, o.to);
  header.push('製表：' + ((o.profile && o.profile.displayName) || '') + '　製表日期：' + todayTaipei());
  var first = o.profile && o.profile.role === 'subject' ? '任課教師' : '導師';
  return {
    title: o.student ? '學生事務紀錄' : '班級事務紀錄',
    headerLines: header,
    columns: ['日期', '分類', '標題', '處理過程', '狀態'],
    rows: recs.map(function (r) {
      var title = o.student || !r.studentNames.length ? r.title : '【' + r.studentNames.join('、') + '】' + r.title;
      var content = r.content || '';
      if (r.points !== '' && r.points !== null && r.points !== undefined) {
        content += (content ? '\n' : '') + '（加扣分 ' + (r.points > 0 ? '+' : '') + r.points + '）';
      }
      return [r.date, r.tagName || '', title, content, statusText_(r)];
    }),
    signatures: [first, '輔導老師', '家長'],
  };
}

/** 親師溝通紀錄單：只含勾選「列入親師溝通」且包含該生的紀錄，不揭露其他學生姓名。 */
function buildParentSheetModel(o) {
  var sid = o.student.id;
  var recs = o.records.filter(function (r) {
    return r.parentVisible && splitIds(r.studentIds).indexOf(sid) >= 0 && inPeriod_(r, o.from, o.to);
  }).slice().sort(byDateAsc_);
  return {
    title: '親師溝通紀錄單',
    headerLines: commonHeader_(o.profile, o.unit, o.student, o.from, o.to),
    columns: ['日期', '分類', '事項', '說明'],
    rows: recs.map(function (r) {
      var multi = splitIds(r.studentIds).length > 1;
      return [r.date, r.tagName || '', r.title + (multi ? '（含其他同學）' : ''), r.content || ''];
    }),
    pointsSummary: '目前累計 ' + o.points + ' 分',
    teacherNote: o.teacherNote || '',
    signatures: ['導師', '家長'],
  };
}

function exportFolder_() {
  var it = DriveApp.getFoldersByName(EXPORT_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(EXPORT_FOLDER);
}

function safeFileName_(s) {
  return String(s).replace(/[\\\/:*?"<>|]/g, '-');
}

/** 依版面資料建立 Google 文件，轉成 PDF 或 docx 放進匯出資料夾，並刪除暫存文件。 */
function renderModelToFile(model, baseName, format) {
  var doc = DocumentApp.create(baseName);
  var body = doc.getBody();
  body.appendParagraph(model.title)
    .setHeading(DocumentApp.ParagraphHeading.HEADING1)
    .setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  model.headerLines.forEach(function (l) { body.appendParagraph(l); });
  if (model.rows.length) {
    var table = body.appendTable([model.columns].concat(model.rows));
    table.getRow(0).editAsText().setBold(true);
  } else {
    body.appendParagraph('（此期間沒有紀錄）');
  }
  if (model.pointsSummary) body.appendParagraph(model.pointsSummary);
  if (model.teacherNote !== undefined) {
    body.appendParagraph('導師的話').setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph(model.teacherNote || '');
  }
  body.appendParagraph('');
  body.appendTable([
    model.signatures.map(function (s) { return s + '簽章'; }),
    model.signatures.map(function () { return '\n\n'; }),
  ]);
  doc.saveAndClose();

  var name = safeFileName_(baseName) + '.' + (format === 'docx' ? 'docx' : 'pdf');
  var docFile = DriveApp.getFileById(doc.getId());
  var blob;
  if (format === 'docx') {
    var resp = UrlFetchApp.fetch('https://docs.google.com/document/d/' + doc.getId() + '/export?format=docx', {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() !== 200) throw new Error('Word 匯出失敗，請改用 PDF 或稍後再試');
    blob = resp.getBlob();
  } else {
    blob = docFile.getAs(MimeType.PDF);
  }
  blob.setName(name);
  var out = exportFolder_().createFile(blob);
  docFile.setTrashed(true);
  return { url: out.getUrl(), name: out.getName() };
}

function exportContext_(o) {
  var unit = requireUnit_(o.unitId);
  var student = null;
  if (o.studentId) {
    student = dbGet('students', o.studentId);
    if (!student || student.unitId !== unit.id) throw new Error('找不到這位學生');
  }
  return { unit: unit, student: student, profile: getProfile_() };
}

function api_exportRecords(o) {
  var c = exportContext_(o);
  var records = api_queryRecords({ unitId: c.unit.id, studentId: o.studentId || '', from: o.from, to: o.to });
  if (!records.length) throw new Error('這個範圍內沒有任何紀錄可以匯出');
  var model = buildRecordReportModel({ profile: c.profile, unit: c.unit, student: c.student, records: records, from: o.from, to: o.to });
  var base = c.unit.name + '_' + (c.student ? c.student.name : '全班') + '_' +
    (o.from || o.to ? (o.from || '') + '~' + (o.to || '') : '全部');
  return renderModelToFile(model, base, o.format);
}

function api_exportParentSheet(o) {
  var c = exportContext_(o);
  if (!c.student) throw new Error('請選擇學生');
  var records = api_queryRecords({ unitId: c.unit.id, studentId: c.student.id, from: o.from, to: o.to });
  var board = api_getPointsBoard(c.unit.id).filter(function (b) { return b.studentId === c.student.id; })[0];
  var model = buildParentSheetModel({
    profile: c.profile, unit: c.unit, student: c.student, records: records,
    points: board ? board.total : 0, from: o.from, to: o.to, teacherNote: o.teacherNote,
  });
  if (!model.rows.length) throw new Error('這段期間沒有勾選「列入親師溝通」的紀錄');
  var base = c.unit.name + '_' + c.student.name + '_親師溝通紀錄單_' +
    (o.from || o.to ? (o.from || '') + '~' + (o.to || '') : '全部');
  return renderModelToFile(model, base, o.format);
}

/** 親師溝通預覽（不產生檔案）。 */
function api_previewParentSheet(o) {
  var c = exportContext_(o);
  if (!c.student) throw new Error('請選擇學生');
  var records = api_queryRecords({ unitId: c.unit.id, studentId: c.student.id, from: o.from, to: o.to });
  var board = api_getPointsBoard(c.unit.id).filter(function (b) { return b.studentId === c.student.id; })[0];
  return buildParentSheetModel({
    profile: c.profile, unit: c.unit, student: c.student, records: records,
    points: board ? board.total : 0, from: o.from, to: o.to, teacherNote: o.teacherNote,
  });
}
