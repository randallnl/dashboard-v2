"""Convert the Monday grant tracking export to private D1 seed SQL. Redirect into .wrangler/."""
import datetime
import json
import re
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile


def read_rows(path):
    with ZipFile(path) as book:
        strings = []
        if 'xl/sharedStrings.xml' in book.namelist():
            strings = [''.join(i.itertext()) for i in ET.fromstring(book.read('xl/sharedStrings.xml'))]
        sheet = ET.fromstring(book.read('xl/worksheets/sheet1.xml'))
        for row in sheet.findall('.//{*}row'):
            values = {}
            for cell in row.findall('{*}c'):
                value = cell.findtext('{*}v') or ''.join(t.text or '' for t in cell.findall('.//{*}t'))
                if value:
                    if cell.get('t') == 's':
                        value = strings[int(value)]
                    values[re.sub('[0-9]', '', cell.get('r'))] = value.strip()
            if values:
                yield row.get('r'), values


def excel_date(value):
    if not value:
        return ''
    return (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(value))).isoformat()


def money(value):
    return int(round(float(value)*100)) if value else None


def grants(path):
    section = ''
    headers = False
    for row, values in read_rows(path):
        name = values.get('A')
        if not name:
            continue  # group total
        if name == 'Name' and values.get('B') == 'Funding Organization':
            headers = True
            continue
        if list(values) == ['A']:
            section = name
            headers = False
            continue
        if not headers:
            raise ValueError(f'Unexpected grant export format at row {row}')
        status = values.get('F') or {'Potential Grants':'Potential','Active Applications':'In progress'}[section]
        yield row, dict(name=name, funder=values.get('B',''), potential=money(values.get('C')),
            deadline=excel_date(values.get('D')), website=values.get('E',''),
            status='Received' if status=='Recieved' else status, requested=money(values.get('G')),
            announcement=values.get('H',''),application=values.get('I',''), received=money(values.get('J')),
            agreement=values.get('K',''),reminder=excel_date(values.get('L')), archived=section=='Past Grants',
            owner='', notes='')


if __name__ == '__main__':
    entries = list(grants(sys.argv[1]))
    if len(entries) != 65:
        raise ValueError('Expected the original 65-record grant export')
    for row, details in entries:
        data = json.dumps(details,ensure_ascii=False).replace("'", "''")
        print(f"INSERT INTO grant_applications(id,details) VALUES('tracking-1797968311-{int(row)}','{data}') ON CONFLICT(id) DO NOTHING;")
