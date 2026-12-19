export const MAP_TAGS = Object.freeze({
    glink: ["text"],
    ptext: ["text"],
    mtext: ["text"],
    tb_ptext_show: ["text"],
    chat_talk: ["text"],
});

function trim(value) {
    if (!value) return "";
    return String(value).replace(/^\s+|\s+$/g, "");
}

function isHanEisu(str) {
    const value = str == null ? "" : str;
    return /^[A-Za-z0-9]*$/.test(value);
}

function isCharaNameAllowed(name) {
    return (
        typeof name === "string" &&
        name.substr(0, 1) !== "&" &&
        name.indexOf("?") === -1 &&
        name.indexOf("？") === -1
    );
}

export function createMapTrans() {
    return {
        scenes: {},
        charas: {},
        tags: {},
        images: {}
    };
}

export class KagParser {
    constructor(options = {}) {
        this.keepSpaceInParameterValue = options.keepSpaceInParameterValue ?? "2";
        this.onWarning = options.onWarning ?? (() => {});
        this.onError = options.onError ?? (() => {});
        this.convertLang = options.convertLang ?? ((_scenario, array_s) => array_s);
        this.currentScenario = options.currentScenario ?? "";
        this.mapTags = options.mapTags ?? MAP_TAGS;
        this.mapTrans = options.mapTrans ?? createMapTrans();
        this.mapTmpChara = options.mapTmpChara ?? {};
        this.mapTmpImage = options.mapTmpImage ?? {};
        this.flagScript = false;
        this.deepIf = 0;
    }

    parse(text, scenario = this.currentScenario) {
        this.currentScenario = scenario ?? "";
        this.flagScript = false;
        this.deepIf = 0;

        const array_s = [];
        const map_label = {};
        const array_row = String(text ?? "").split("\n");
        let flag_comment = false;

        for (let i = 0; i < array_row.length; i++) {
            const line_str = trim(array_row[i]);
            const first_char = line_str.substr(0, 1);

            if (line_str.indexOf("endscript") !== -1) this.flagScript = false;

            if (flag_comment === true && line_str === "*/") {
                flag_comment = false;
            } else if (line_str === "/*") {
                flag_comment = true;
            } else if (flag_comment === true || first_char === ";") {
                continue;
            } else if (first_char === "#") {
                const tmp_line = trim(line_str.replace("#", ""));
                let chara_name = "";
                let chara_face = "";

                if (tmp_line.split(":").length > 1) {
                    const array_line = tmp_line.split(":");
                    chara_name = array_line[0];
                    chara_face = array_line[1];
                } else {
                    chara_name = tmp_line;
                }

                array_s.push({
                    line: i,
                    name: "chara_ptext",
                    pm: { name: chara_name, face: chara_face },
                    val: ""
                });
            } else if (first_char === "*") {
                const label_tmp = line_str.substr(1, line_str.length).split("|");
                let label_val = "";
                const label_key = trim(label_tmp[0]);

                if (label_tmp.length > 1) label_val = trim(label_tmp[1]);

                const label_obj = {
                    name: "label",
                    pm: {
                        line: i,
                        index: array_s.length,
                        label_name: label_key,
                        val: label_val
                    },
                    val: label_val
                };

                if (map_label[label_obj.pm.label_name]) {
                    this.onWarning("duplicate_label", { name: label_obj.pm.label_name });
                } else {
                    map_label[label_obj.pm.label_name] = label_obj.pm;
                }

                array_s.push(label_obj);
            } else if (first_char === "@") {
                array_s.push(this.makeTag(line_str.substr(1, line_str.length), i));
            } else {
                let line = line_str;
                if (first_char === "_") line = line.substring(1, line.length);

                const array_char = line.split("");
                let text = "";
                let tag_str = "";
                let scanning_tag = false;
                let deep_kakko = 0;
                let start_quot = "";
                let flag_escape = false;

                for (let j = 0; j < array_char.length; j++) {
                    const c = array_char[j];

                    if (this.flagScript) {
                        text += c;
                    } else if (scanning_tag) {
                        if (c === "]") {
                            if (start_quot !== "") {
                                tag_str += c;
                            } else {
                                deep_kakko--;

                                if (deep_kakko === 0) {
                                    scanning_tag = false;
                                    array_s.push(this.makeTag(tag_str, i));
                                    tag_str = "";
                                    start_quot = "";
                                } else {
                                    tag_str += c;
                                }
                            }
                        } else if (c === "[") {
                            if (start_quot === "") deep_kakko++;
                            tag_str += c;
                        } else if (c === '"' || c === "'" || c === "`") {
                            if (start_quot === c) {
                                start_quot = "";
                            } else if (start_quot === "") {
                                start_quot = c;
                            }
                            tag_str += c;
                        } else {
                            tag_str += c;
                        }
                    } else if (flag_escape) {
                        text += c;
                        flag_escape = false;
                    } else if (c === "[") {
                        scanning_tag = true;
                        deep_kakko++;

                        if (text !== "") {
                            array_s.push({
                                line: i,
                                name: "text",
                                pm: { val: text },
                                val: text,
                                is_entity_disabled: true
                            });
                            text = "";
                        }
                    } else if (c === "\\") {
                        flag_escape = true;
                    } else {
                        text += c;
                    }
                }

                if (tag_str) {
                    if (tag_str.slice(-1) === "]") {
                        const tag_str_fixed = tag_str.slice(0, tag_str.length - 1);
                        this.onWarning(
                            "compensate_missing_quart",
                            { before: tag_str, after: tag_str_fixed },
                            false
                        );
                        tag_str = tag_str_fixed;
                    }
                    array_s.push(this.makeTag(tag_str, i));
                }

                if (text) {
                    array_s.push({
                        line: i,
                        name: "text",
                        pm: { val: text },
                        val: text,
                        is_entity_disabled: true
                    });
                }
            }
        }

        this.convertLang(this.currentScenario, array_s);

        if (this.deepIf !== 0) {
            this.onError("if_and_endif_do_not_match");
            this.deepIf = 0;
        }

        return { array_s, map_label };
    }

    makeTag(str, line) {
        const obj = { line, name: "", pm: {}, val: "" };
        const array_c = str.split("");
        const keepSpaceConfig = this.keepSpaceInParameterValue;
        let flag_escape = false;
        let scanning_state = 1;
        let tag_name = "";
        let param_name = "";
        let param_value = "";
        let end_char_of_param_value = "";

        const makeParam = () => {
            obj.pm[param_name] = param_value;
            const param_value_trim = trim(param_value);

            if (param_value_trim === "undefined") obj.pm[param_name] = "";
            if (keepSpaceConfig !== "3") obj.pm[param_name] = param_value_trim;
        };

        for (let j = 0; j < array_c.length; j++) {
            const c = array_c[j];

            switch (scanning_state) {
                case 1:
                    if (c === " ") {
                        if (tag_name !== "") scanning_state = 2;
                    } else {
                        tag_name += c;
                    }
                    break;
                case 2:
                    if (c === " ") {
                        if (param_name !== "") scanning_state = 3;
                    } else if (c === "=") {
                        scanning_state = 4;
                    } else {
                        param_name += c;
                    }
                    break;
                case 3:
                    if (c === "=") {
                        scanning_state = 4;
                    } else if (c === " ") {
                        break;
                    } else {
                        obj.pm[param_name] = "";
                        param_name = c;
                        scanning_state = 2;
                    }
                    break;
                case 4:
                    if (c === '"' || c === "'" || c === "`") {
                        end_char_of_param_value = c;
                        scanning_state = 5;
                    } else if (c === " ") {
                        break;
                    } else {
                        end_char_of_param_value = " ";
                        param_value = c;
                        scanning_state = 5;
                    }
                    break;
                case 5:
                    if (c === end_char_of_param_value) {
                        if (flag_escape) {
                            flag_escape = false;
                            param_value += c;
                        } else {
                            makeParam();
                            param_name = "";
                            param_value = "";
                            end_char_of_param_value = "";
                            scanning_state = 2;
                        }
                    } else {
                        let value = c;

                        if (
                            end_char_of_param_value !== "`" &&
                            value === " " &&
                            keepSpaceConfig === "1"
                        ) {
                            value = "";
                        }

                        if (flag_escape) {
                            param_value += value;
                        } else if (value === "\\") {
                            flag_escape = true;
                        } else {
                            param_value += value;
                        }
                    }
                    break;
                default:
                    break;
            }
        }

        if (param_name !== "") makeParam();

        obj.name = tag_name;

        if (obj.name === "iscript") this.flagScript = true;
        if (obj.name === "endscript") this.flagScript = false;

        switch (obj.name) {
            case "if":
                this.deepIf++;
                obj.pm.deep_if = this.deepIf;
                break;
            case "elsif":
            case "else":
                obj.pm.deep_if = this.deepIf;
                break;
            case "endif":
                obj.pm.deep_if = this.deepIf;
                this.deepIf--;
                break;
            default:
                break;
        }

        return obj;
    }

    makeMapScene(scenario, array_s) {
        const selected_scene = scenario;
        const scene = {
            scenario: {},
            tag: {},
            chara: {},
            image: {}
        };

        this.mapTrans.scenes[selected_scene] = scene;

        let is_script = false;

        for (const tobj of array_s) {
            if (tobj.name === "iscript") {
                is_script = true;
            } else if (tobj.name === "endscript") {
                is_script = false;
            } else if (tobj.name === "chara_new") {
                const name = tobj.pm.name;

                this.mapTmpChara[name] = tobj.pm;

                if (isCharaNameAllowed(name) && tobj.pm.jname) {
                    scene.chara[tobj.pm.jname] = "";
                }
            } else if (tobj.name === "chara_ptext") {
                const name = tobj.pm.name;

                if (typeof name !== "string" || name === "") continue;

                const registered_chara = this.mapTmpChara[name];

                if (registered_chara && registered_chara.jname !== "") {
                    if (
                        isCharaNameAllowed(registered_chara.jname) &&
                        !isHanEisu(registered_chara.jname)
                    ) {
                        scene.chara[registered_chara.jname] = "";
                    }
                } else if (isCharaNameAllowed(name) && !isHanEisu(name)) {
                    scene.chara[name] = "";
                }
            } else if (tobj.name === "add_lang_img") {
                if (tobj.pm.filename && tobj.pm.text) {
                    this.mapTmpImage[tobj.pm.text] = tobj.pm.filename;
                    scene.image[tobj.pm.text] = "";
                }
            } else if (tobj.name === "button") {
                if (String(selected_scene).toLowerCase().indexOf("title") === -1) continue;

                let button_str = "";
                const target = tobj.pm.target ? String(tobj.pm.target).toLowerCase() : "";

                if (target.indexOf("start") !== -1) {
                    button_str = "ゲームスタート";
                } else if (target.indexOf("load") !== -1) {
                    button_str = "ゲームロード";
                } else if (tobj.pm.role === "load") {
                    button_str = "ゲームロード";
                } else if (target.indexOf("config") !== -1) {
                    button_str = "コンフィグ";
                } else if (tobj.pm.storage === "config.ks") {
                    button_str = "コンフィグ";
                }

                if (button_str !== "" && !this.mapTmpImage[button_str]) {
                    this.mapTmpImage[button_str] = tobj.pm.graphic;
                    scene.image[button_str] = "";
                }
            } else if (tobj.name === "text") {
                if (!is_script) scene.scenario[tobj.pm.val] = "";
            } else {
                const pm_names = this.mapTags[tobj.name];

                if (!pm_names) continue;

                for (const pm_name of pm_names) {
                    const value = tobj.pm[pm_name];

                    if (
                        typeof value !== "string" ||
                        value.length === 0 ||
                        value.substr(0, 1) === "&" ||
                        value.substr(0, 1) === "%"
                    ) {
                        continue;
                    }

                    if (!scene.tag[tobj.name]) scene.tag[tobj.name] = {};
                    if (!scene.tag[tobj.name][pm_name]) scene.tag[tobj.name][pm_name] = {};

                    scene.tag[tobj.name][pm_name][value] = "";
                }
            }
        }

        return scene;
    }

    extract(scenario, text) {
        const parsed = this.parse(text, scenario);
        return this.makeMapScene(scenario, parsed.array_s);
    }

    extractMapTrans(scenario, text) {
        this.extract(scenario, text);
        return this.mapTrans;
    }
}

export function parseScenario(text, options = {}) {
    const parser = options.parser ?? new KagParser(options);
    return parser.parse(text, options.scenario);
}

export function extractMapTrans(scenario, text, options = {}) {
    const parser = options.parser ?? new KagParser(options);
    parser.extract(scenario, text);
    return parser.mapTrans;
}

export default {
    KagParser,
    createMapTrans,
    parseScenario,
    extractMapTrans
};
