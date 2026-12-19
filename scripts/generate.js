import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { KagParser, MAP_TAGS } from "./depends/parser.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEBSITE_DIR = path.join(ROOT, "website");
const DATA_DIR = path.join(WEBSITE_DIR, "data");
const SCENARIO_DIR = path.join(DATA_DIR, "scenario");
const OUTPUT_DIR = path.join(ROOT, "translations");
const GAME_ID = 14813;
const SCHEMA_VERSION = "1.0";
const TARGET_NAMESPACE = "urn:tyrano-android:translations:1";
const TRANSLATION_LANGS = ["zh-hans", "zh-hant"];
const TARGET_LANG_CODES = ["en", "zh-hans", "zh-hant", "ko", "ru", "de", "fr", "es", "pt-br"];

function sha256(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
}

function shortId(parts) {
    return `e${crypto.createHash("sha1").update(parts.join("\u001f")).digest("hex").slice(0, 16)}`;
}

function escapeXml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function walk(dir) {
    const result = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) result.push(...walk(fullPath));
        else if (entry.isFile() && entry.name.endsWith(".ks")) result.push(fullPath);
    }
    return result;
}

function fourSpaceIndent(text) {
    return text.replace(/^( +)/gm, (spaces) => spaces.repeat(2));
}

function buildLineMaps(array_s) {
    const text = new Map();
    const tag = new Map();

    for (const item of array_s) {
        if (item.name === "text" && typeof item.pm?.val === "string") {
            if (!text.has(item.pm.val)) text.set(item.pm.val, []);
            if (!text.get(item.pm.val).includes(item.line)) text.get(item.pm.val).push(item.line);
        }

        const pm_names = MAP_TAGS[item.name];
        if (!pm_names) continue;

        for (const pm_name of pm_names) {
            const value = item.pm?.[pm_name];
            if (typeof value !== "string") continue;

            const key = `${item.name}\u001f${pm_name}\u001f${value}`;
            if (!tag.has(key)) tag.set(key, []);
            if (!tag.get(key).includes(item.line)) tag.get(key).push(item.line);
        }
    }

    return { text, tag };
}

function lineAttr(lines) {
    return lines?.length ? ` line="${lines[0]}"` : "";
}

function writeOccurrences(out, indent, lines) {
    if (!lines?.length) return;

    out.push(`${" ".repeat(indent)}<occurrences>`);
    for (const line of lines) {
        out.push(`${" ".repeat(indent + 2)}<occurrence line="${line}"/>`);
    }
    out.push(`${" ".repeat(indent)}</occurrences>`);
}

function writeTranslations(out, indent, source) {
    out.push(`${" ".repeat(indent)}<translations>`);
    for (const lang of TRANSLATION_LANGS) {
        out.push(
            `${" ".repeat(indent + 2)}<translation lang="${lang}" status="placeholder" source="seed" xml:space="preserve">${escapeXml(source)}</translation>`
        );
    }
    out.push(`${" ".repeat(indent)}</translations>`);
}

function writeSource(out, indent, source) {
    out.push(`${" ".repeat(indent)}<source xml:space="preserve">${escapeXml(source)}</source>`);
}

function buildXml(scenes, chara_entries, image_entries, parser) {
    const out = [];
    const generated_at = new Date().toISOString();
    const source_hash = sha256(scenes.map((item) => item.text).join("\n"));

    out.push(`<?xml version="1.0" encoding="utf-8"?>`);
    out.push(
        `<gameTranslationCatalog xmlns="${TARGET_NAMESPACE}" schemaVersion="${SCHEMA_VERSION}" gameId="${GAME_ID}" sourceLanguage="ja" generatedAt="${generated_at}" sourceHash="${source_hash}" generator="scripts/depends/parser.js">`
    );

    out.push(`  <targetLanguages>`);
    for (const code of TARGET_LANG_CODES) {
        out.push(`    <language code="${code}"/>`);
    }
    out.push(`  </targetLanguages>`);

    out.push(`  <sharedEntries>`);

    out.push(`    <charaEntries>`);
    for (const [source, info] of chara_entries) {
        out.push(`      <charaEntry id="${info.id}">`);
        writeSource(out, 8, source);
        writeTranslations(out, 8, source);
        out.push(`      </charaEntry>`);
    }
    out.push(`    </charaEntries>`);

    out.push(`    <imageEntries>`);
    for (const [source, info] of image_entries) {
        const filename_attr = info.filename ? ` filename="${escapeXml(info.filename)}"` : "";
        out.push(`      <imageEntry id="${info.id}"${filename_attr}>`);
        writeSource(out, 8, source);
        writeTranslations(out, 8, source);
        out.push(`      </imageEntry>`);
    }
    out.push(`    </imageEntries>`);

    out.push(`  </sharedEntries>`);
    out.push(`  <scenarios>`);

    for (const item of scenes) {
        out.push(`    <scenario file="${escapeXml(item.scenario)}" sha256="${item.sha256}">`);

        out.push(`      <textEntries>`);
        for (const source of Object.keys(item.scene.scenario)) {
            const id = shortId(["text", item.scenario, source]);
            const lines = item.lines.text.get(source);

            out.push(`        <textEntry id="${id}"${lineAttr(lines)}>`);
            writeSource(out, 10, source);
            writeTranslations(out, 10, source);
            writeOccurrences(out, 10, lines);
            out.push(`        </textEntry>`);
        }
        out.push(`      </textEntries>`);

        out.push(`      <tagEntries>`);
        for (const tag_name of Object.keys(item.scene.tag)) {
            for (const param_name of Object.keys(item.scene.tag[tag_name])) {
                for (const source of Object.keys(item.scene.tag[tag_name][param_name])) {
                    const id = shortId(["tag", item.scenario, tag_name, param_name, source]);
                    const lines = item.lines.tag.get(`${tag_name}\u001f${param_name}\u001f${source}`);

                    out.push(
                        `        <tagEntry id="${id}" tag="${escapeXml(tag_name)}" param="${escapeXml(param_name)}"${lineAttr(lines)}>`
                    );
                    writeSource(out, 10, source);
                    writeTranslations(out, 10, source);
                    writeOccurrences(out, 10, lines);
                    out.push(`        </tagEntry>`);
                }
            }
        }
        out.push(`      </tagEntries>`);

        const chara_keys = Object.keys(item.scene.chara);
        if (chara_keys.length) {
            out.push(`      <charaRefs>`);
            for (const key of chara_keys) {
                out.push(`        <entryRef ref="${chara_entries.get(key).id}"/>`);
            }
            out.push(`      </charaRefs>`);
        }

        const image_keys = Object.keys(item.scene.image);
        if (image_keys.length) {
            out.push(`      <imageRefs>`);
            for (const key of image_keys) {
                out.push(`        <entryRef ref="${image_entries.get(key).id}"/>`);
            }
            out.push(`      </imageRefs>`);
        }

        out.push(`    </scenario>`);
    }

    out.push(`  </scenarios>`);
    out.push(`</gameTranslationCatalog>`);

    return `${out.join("\n")}\n`;
}

function buildXsd() {
    return `<?xml version="1.0" encoding="utf-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
  xmlns:xml="http://www.w3.org/XML/1998/namespace"
  xmlns:t="${TARGET_NAMESPACE}"
  targetNamespace="${TARGET_NAMESPACE}"
  elementFormDefault="qualified"
  attributeFormDefault="unqualified">

  <xs:import namespace="http://www.w3.org/XML/1998/namespace" schemaLocation="http://www.w3.org/2001/xml.xsd"/>

  <xs:simpleType name="languageCode">
    <xs:restriction base="xs:string">
      <xs:enumeration value="en"/>
      <xs:enumeration value="zh-hans"/>
      <xs:enumeration value="zh-hant"/>
      <xs:enumeration value="ko"/>
      <xs:enumeration value="ru"/>
      <xs:enumeration value="de"/>
      <xs:enumeration value="fr"/>
      <xs:enumeration value="es"/>
      <xs:enumeration value="pt-br"/>
    </xs:restriction>
  </xs:simpleType>

  <xs:simpleType name="translationStatus">
    <xs:restriction base="xs:string">
      <xs:enumeration value="translated"/>
      <xs:enumeration value="reviewed"/>
      <xs:enumeration value="machine"/>
      <xs:enumeration value="placeholder"/>
      <xs:enumeration value="needs-review"/>
    </xs:restriction>
  </xs:simpleType>

  <xs:simpleType name="nonEmptyText">
    <xs:restriction base="xs:string">
      <xs:minLength value="1"/>
    </xs:restriction>
  </xs:simpleType>

  <xs:simpleType name="entryIdType">
    <xs:restriction base="xs:ID">
      <xs:pattern value="e[0-9a-f]{16}"/>
    </xs:restriction>
  </xs:simpleType>

  <xs:simpleType name="hashType">
    <xs:restriction base="xs:string">
      <xs:pattern value="[0-9a-f]{64}"/>
    </xs:restriction>
  </xs:simpleType>

  <xs:simpleType name="ksPathType">
    <xs:restriction base="xs:string">
      <xs:minLength value="1"/>
      <xs:pattern value=".+\\.ks"/>
    </xs:restriction>
  </xs:simpleType>

  <xs:complexType name="localizedText">
    <xs:simpleContent>
      <xs:extension base="t:nonEmptyText">
        <xs:attribute ref="xml:space" use="optional" fixed="preserve"/>
      </xs:extension>
    </xs:simpleContent>
  </xs:complexType>

  <xs:complexType name="translationType">
    <xs:simpleContent>
      <xs:extension base="t:localizedText">
        <xs:attribute name="lang" type="t:languageCode" use="required"/>
        <xs:attribute name="status" type="t:translationStatus" use="optional"/>
        <xs:attribute name="source" type="xs:string" use="optional"/>
        <xs:attribute name="updatedAt" type="xs:dateTime" use="optional"/>
      </xs:extension>
    </xs:simpleContent>
  </xs:complexType>

  <xs:complexType name="translationsType">
    <xs:sequence>
      <xs:element name="translation" type="t:translationType" minOccurs="0" maxOccurs="9"/>
    </xs:sequence>
  </xs:complexType>

  <xs:element name="translations" type="t:translationsType">
    <xs:unique name="uniqueTranslationLang">
      <xs:selector xpath="t:translation"/>
      <xs:field xpath="@lang"/>
    </xs:unique>
  </xs:element>

  <xs:complexType name="occurrencesType">
    <xs:sequence>
      <xs:element name="occurrence" maxOccurs="unbounded">
        <xs:complexType>
          <xs:attribute name="line" type="xs:nonNegativeInteger" use="required"/>
        </xs:complexType>
      </xs:element>
    </xs:sequence>
  </xs:complexType>

  <xs:complexType name="entryBaseType">
    <xs:sequence>
      <xs:element name="source" type="t:localizedText"/>
      <xs:element ref="t:translations"/>
      <xs:element name="occurrences" type="t:occurrencesType" minOccurs="0"/>
    </xs:sequence>
    <xs:attribute name="id" type="t:entryIdType" use="required"/>
    <xs:attribute name="line" type="xs:nonNegativeInteger" use="optional"/>
    <xs:attribute name="hash" type="xs:string" use="optional"/>
  </xs:complexType>

  <xs:complexType name="textEntryType">
    <xs:complexContent>
      <xs:extension base="t:entryBaseType"/>
    </xs:complexContent>
  </xs:complexType>

  <xs:complexType name="tagEntryType">
    <xs:complexContent>
      <xs:extension base="t:entryBaseType">
        <xs:attribute name="tag" type="t:nonEmptyText" use="required"/>
        <xs:attribute name="param" type="t:nonEmptyText" use="required"/>
      </xs:extension>
    </xs:complexContent>
  </xs:complexType>

  <xs:complexType name="charaEntryType">
    <xs:complexContent>
      <xs:extension base="t:entryBaseType">
        <xs:attribute name="definedIn" type="t:ksPathType" use="optional"/>
      </xs:extension>
    </xs:complexContent>
  </xs:complexType>

  <xs:complexType name="imageEntryType">
    <xs:complexContent>
      <xs:extension base="t:entryBaseType">
        <xs:attribute name="filename" type="xs:string" use="optional"/>
      </xs:extension>
    </xs:complexContent>
  </xs:complexType>

  <xs:complexType name="textEntriesType">
    <xs:sequence>
      <xs:element name="textEntry" type="t:textEntryType" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
  </xs:complexType>

  <xs:complexType name="tagEntriesType">
    <xs:sequence>
      <xs:element name="tagEntry" type="t:tagEntryType" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
  </xs:complexType>

  <xs:complexType name="charaEntriesType">
    <xs:sequence>
      <xs:element name="charaEntry" type="t:charaEntryType" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
  </xs:complexType>

  <xs:complexType name="imageEntriesType">
    <xs:sequence>
      <xs:element name="imageEntry" type="t:imageEntryType" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
  </xs:complexType>

  <xs:complexType name="refsType">
    <xs:sequence>
      <xs:element name="entryRef" maxOccurs="unbounded">
        <xs:complexType>
          <xs:attribute name="ref" type="xs:IDREF" use="required"/>
        </xs:complexType>
      </xs:element>
    </xs:sequence>
  </xs:complexType>

  <xs:complexType name="scenarioType">
    <xs:sequence>
      <xs:element name="textEntries" type="t:textEntriesType"/>
      <xs:element name="tagEntries" type="t:tagEntriesType"/>
      <xs:element name="charaRefs" type="t:refsType" minOccurs="0"/>
      <xs:element name="imageRefs" type="t:refsType" minOccurs="0"/>
    </xs:sequence>
    <xs:attribute name="file" type="t:ksPathType" use="required"/>
    <xs:attribute name="sha256" type="t:hashType" use="optional"/>
  </xs:complexType>

  <xs:complexType name="scenariosType">
    <xs:sequence>
      <xs:element name="scenario" type="t:scenarioType" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
  </xs:complexType>

  <xs:element name="scenarios" type="t:scenariosType">
    <xs:unique name="uniqueScenarioFile">
      <xs:selector xpath="t:scenario"/>
      <xs:field xpath="@file"/>
    </xs:unique>
  </xs:element>

  <xs:complexType name="targetLanguageType">
    <xs:attribute name="code" type="t:languageCode" use="required"/>
  </xs:complexType>

  <xs:complexType name="targetLanguagesType">
    <xs:sequence>
      <xs:element name="language" type="t:targetLanguageType" minOccurs="0" maxOccurs="9"/>
    </xs:sequence>
  </xs:complexType>

  <xs:element name="targetLanguages" type="t:targetLanguagesType">
    <xs:unique name="uniqueTargetLanguageCode">
      <xs:selector xpath="t:language"/>
      <xs:field xpath="@code"/>
    </xs:unique>
  </xs:element>

  <xs:complexType name="sharedEntriesType">
    <xs:sequence>
      <xs:element name="charaEntries" type="t:charaEntriesType"/>
      <xs:element name="imageEntries" type="t:imageEntriesType"/>
    </xs:sequence>
  </xs:complexType>

  <xs:complexType name="catalogType">
    <xs:sequence>
      <xs:element ref="t:targetLanguages"/>
      <xs:element name="sharedEntries" type="t:sharedEntriesType"/>
      <xs:element ref="t:scenarios"/>
    </xs:sequence>
    <xs:attribute name="schemaVersion" type="xs:string" fixed="${SCHEMA_VERSION}" use="required"/>
    <xs:attribute name="gameId" type="xs:positiveInteger" use="required"/>
    <xs:attribute name="sourceLanguage" type="xs:string" fixed="ja" use="required"/>
    <xs:attribute name="generatedAt" type="xs:dateTime" use="optional"/>
    <xs:attribute name="sourceHash" type="t:hashType" use="optional"/>
    <xs:attribute name="generator" type="xs:string" use="optional"/>
  </xs:complexType>

  <xs:element name="gameTranslationCatalog" type="t:catalogType"/>
</xs:schema>
`;
}

function main() {
    const ks_files = walk(WEBSITE_DIR).sort();
    let current_scenario = "";
    const warnings = [];
    const errors = [];

    const parser = new KagParser({
        onWarning: (code, detail) => warnings.push({ scenario: current_scenario, code, detail }),
        onError: (code) => errors.push({ scenario: current_scenario, code })
    });

    const scenes = [];

    for (const file of ks_files) {
        const text = fs.readFileSync(file, "utf8");
        const base_dir = file.startsWith(`${SCENARIO_DIR}${path.sep}`) ? SCENARIO_DIR : DATA_DIR;
        current_scenario = path.relative(base_dir, file).split(path.sep).join("/");

        const parsed = parser.parse(text, current_scenario);
        const scene = parser.makeMapScene(current_scenario, parsed.array_s);

        scenes.push({
            scenario: current_scenario,
            text,
            sha256: sha256(text),
            scene,
            lines: buildLineMaps(parsed.array_s)
        });
    }

    const chara_entries = new Map();
    const image_entries = new Map();

    for (const item of scenes) {
        for (const source of Object.keys(item.scene.chara)) {
            if (!chara_entries.has(source)) {
                chara_entries.set(source, { id: shortId(["chara", source]) });
            }
        }

        for (const source of Object.keys(item.scene.image)) {
            if (!image_entries.has(source)) {
                image_entries.set(source, {
                    id: shortId(["image", source]),
                    filename: parser.mapTmpImage[source] || ""
                });
            }
        }
    }

    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUTPUT_DIR, "14813.xml"), fourSpaceIndent(buildXml(scenes, chara_entries, image_entries, parser)), "utf8");
    fs.writeFileSync(path.join(OUTPUT_DIR, "translation.xsd"), fourSpaceIndent(buildXsd()), "utf8");

    const counts = {
        scenarios: scenes.length,
        text: scenes.reduce((sum, item) => sum + Object.keys(item.scene.scenario).length, 0),
        tag: scenes.reduce((sum, item) => {
            for (const tag_name of Object.keys(item.scene.tag)) {
                for (const param_name of Object.keys(item.scene.tag[tag_name])) {
                    sum += Object.keys(item.scene.tag[tag_name][param_name]).length;
                }
            }
            return sum;
        }, 0),
        chara: chara_entries.size,
        image: image_entries.size,
        warnings: warnings.length,
        errors: errors.length
    };

    console.log(JSON.stringify(counts, null, 2));
}

main();
