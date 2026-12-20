const map_back_to_title = {
    "EN": "Back to Title Screen?",
    "ZH-HANS": "返回标题画面？",
    "ZH-HANT": "返回標題畫面？",
    "KO": "타이틀 화면으로 돌아가시겠습니까?",
    "RU": "Вернуться на титульный экран?",
    "DE": "Zurück zum Titelbildschirm?",
    "FR": "Retourner à l'écran titre?",
    "ES": "¿Volver a la pantalla de título?",
    "PT-BR": "Voltar à tela de título?",
    "JA": "タイトル画面に戻りますか？"
};

const map_tap_start = {
    "EN": "Tap to Start",
    "ZH-HANS": "点击开始",
    "ZH-HANT": "點擊開始",
    "KO": "탭하여 시작",
    "RU": "Нажмите, чтобы начать",
    "DE": "Tippen zum Starten",
    "FR": "Appuyez pour commencer",
    "ES": "Toca para comenzar",
    "PT-BR": "Toque para começar",
    "JA": "タップして開始"
};

window.initTranslate = function () {
    // ローカルの texts.xml から翻訳を読み込む

    // URLのクエリ文字列を取得
    const queryString = window.location.search;
    const params = new URLSearchParams(queryString);

    const target_lang = (params.get('lang') || "JA").toUpperCase();
    const target_lang_code = target_lang.toLowerCase();

    const TEXT_XML_PATH = "./res/texts.xml";
    const TEXT_XML_NS = "urn:tyrano-android:translations:1";
    const novecole_map_lang = { "scenes": {}, "charas": {}, "tags": {}, "images": {} };

    const texts_ready = loadTexts();

    //非対応の言語の場合は即座に終了させる
    if (!map_tap_start[target_lang]) {

        TYRANO.kag.layer.showEventLayer();
    }

    /*
    var str_tap_start = map_tap_start[target_lang];
    
    //first.ksのタップしてスタートがあった場合、それぞれの言語に変更する
    for(let i=0;i<TYRANO.kag.ftag.array_tag.length;i++){
        
        let tobj = TYRANO.kag.ftag.array_tag[i];
        if(tobj.name=="text"){
           if(tobj.val=="タップしてスタート"){
                TYRANO.kag.ftag.array_tag[i].val=str_tap_start;
                TYRANO.kag.ftag.array_tag[i].pm.val=str_tap_start;
                break;
            } 
        }
        
    } 
    */

    TYRANO.kag.lang = target_lang;

    //タイトルへ戻るの調整
    TYRANO.kag.backTitle = function () {

        let text = map_back_to_title[
            TYRANO.kag.lang || target_lang
        ];

        $.confirm(
            text,
            function () {
                location.reload();
            },
            function () {
                return false;
            },
        );

    };


    TYRANO.kag.loadScenario = function (file_name, call_back) {

        var that = TYRANO.kag;
        that.stat.is_strong_stop = true;
        that.stat.current_scenario = file_name;

        //同じディレクトリにある、KAG関連のデータを読み込み

        var file_url = "";

        if ($.isHTTP(file_name)) {
            file_url = file_name;
        } else {
            file_url = "./data/scenario/" + file_name;
        }

        if (that.cache_scenario) {
            //キャッシュ確認
            if (that.cache_scenario[file_url]) {
                if (call_back) {
                    var result_obj = that.cache_scenario[file_url];

                    var tag_obj = result_obj.array_s;
                    var map_label = result_obj.map_label;

                    //ラベル情報を格納
                    that.stat.map_label = map_label;
                    that.stat.is_strong_stop = false;
                    call_back(tag_obj);
                }
            } else {
                $.loadText(file_url, async function (text_str) {
                    var result_obj = await that.parser.parseScenario(text_str);
                    that.cache_scenario[file_url] = result_obj;

                    var tag_obj = result_obj.array_s;
                    var map_label = result_obj.map_label;

                    //ラベル情報を格納
                    that.stat.map_label = map_label;
                    that.stat.is_strong_stop = false;

                    if (call_back) {
                        call_back(tag_obj);
                    }
                });
            }

        } else {

            $.loadText(file_url, async function (text_str) {
                var result_obj = await that.parser.parseScenario(text_str);

                var tag_obj = result_obj.array_s;
                var map_label = result_obj.map_label;

                //ラベル情報を格納
                that.stat.map_label = map_label;
                that.stat.is_strong_stop = false;

                if (call_back) {
                    call_back(tag_obj);
                }
            });


        }

    }


    TYRANO.kag.parser.parseScenario_sub = TYRANO.kag.parser.parseScenario;

    TYRANO.kag.parser.parseScenario = async (text_str) => {

        //翻訳が必要な場合はここでarray_sの中身を解析して翻訳する
        //TYRANO.kag.convertLang(that.kag.stat.current_scenario, array_s);

        let result = TYRANO.kag.parser.parseScenario_sub(text_str);

        result = trans_text(result);

        return result;

    }

    const trans_text = async (result) => {

        await texts_ready;

        if (target_lang_code === "ja") {
            return result;
        }

        const scenario = TYRANO.kag.stat.current_scenario;

        if (!novecole_map_lang["scenes"][scenario]) {
            return result;
        }

        const array_s = TYRANO.kag.convertLang(scenario, result.array_s);
        result.array_s = array_s;

        return result;

    }

    function nsElements(parent, name) {
        return parent.getElementsByTagNameNS(TEXT_XML_NS, name);
    }

    function elementText(parent, name) {
        const element = nsElements(parent, name)[0];
        return element ? element.textContent : "";
    }

    function translationOf(translations_element, lang) {
        if (!translations_element) return "";

        const nodes = nsElements(translations_element, "translation");
        for (const node of nodes) {
            if ((node.getAttribute("lang") || "").toLowerCase() === lang) {
                return node.textContent;
            }
        }
        return "";
    }

    function loadTexts() {
        if (target_lang_code === "ja") {
            return Promise.resolve();
        }

        return new Promise((resolve) => {
            $.loadText(TEXT_XML_PATH, function (xml_text) {
                try {
                    if (!xml_text) {
                        console.warn("texts.xml is empty; translation disabled");
                        resolve();
                        return;
                    }

                    const parsed_xml = new DOMParser().parseFromString(xml_text, "application/xml");
                    const parser_errors = parsed_xml.getElementsByTagName("parsererror");
                    if (parser_errors.length > 0) {
                        throw new Error(parser_errors[0].textContent);
                    }

                    const root = parsed_xml.documentElement;

                    for (const scenario of nsElements(root, "scenario")) {
                        const file = scenario.getAttribute("file");
                        if (!file) continue;

                        const scene = { "scenario": {}, "tag": {} };
                        novecole_map_lang["scenes"][file] = scene;

                        for (const entry of nsElements(scenario, "textEntry")) {
                            const source = elementText(entry, "source");
                            const translated = translationOf(nsElements(entry, "translations")[0], target_lang_code);
                            if (source && translated) scene.scenario[source] = translated;
                        }

                        for (const entry of nsElements(scenario, "tagEntry")) {
                            const tag_name = entry.getAttribute("tag");
                            const param_name = entry.getAttribute("param");
                            const source = elementText(entry, "source");
                            const translated = translationOf(nsElements(entry, "translations")[0], target_lang_code);
                            if (!tag_name || !param_name || !source || !translated) continue;

                            if (!scene.tag[tag_name]) scene.tag[tag_name] = {};
                            if (!scene.tag[tag_name][param_name]) scene.tag[tag_name][param_name] = {};
                            scene.tag[tag_name][param_name][source] = translated;
                        }
                    }

                    for (const entry of nsElements(root, "charaEntry")) {
                        const source = elementText(entry, "source");
                        const translated = translationOf(nsElements(entry, "translations")[0], target_lang_code);
                        if (source && translated) novecole_map_lang["charas"][source] = translated;
                    }

                    const lang_images = {};
                    for (const entry of nsElements(root, "imageEntry")) {
                        const translated = translationOf(nsElements(entry, "translations")[0], target_lang_code);
                        const filename = entry.getAttribute("filename");
                        if (translated && filename) lang_images[filename] = translated;
                    }
                    TYRANO.kag.stat._lang_img = $.extend({}, TYRANO.kag.stat._lang_img || {}, lang_images);

                    console.log("texts.xml loaded", {
                        scenario: Object.keys(novecole_map_lang["scenes"]).length,
                        chara: Object.keys(novecole_map_lang["charas"]).length,
                        lang: target_lang_code
                    });
                } catch (e) {
                    console.error("failed to load texts.xml; fallback to original text", e);
                }

                resolve();
            });
        });
    }


    TYRANO.kag.convertLang = (scenario, array_s) => {

        if (!novecole_map_lang["scenes"][scenario]) {
            return array_s;
        }

        let map_trans = novecole_map_lang["scenes"][scenario];
        let map_charas = novecole_map_lang["charas"];

        let is_script = false;

        for (let i = 0; i < array_s.length; i++) {

            const tobj = array_s[i];

            if (tobj.name === "iscript") {
                is_script = true;
            } else if (tobj.name === "endscript") {
                is_script = false;
            } else if (tobj.name === "ruby") {
                //rubyは無効化しよう
                tobj.pm.text = "　";
            } else if (tobj.name === "text") {

                if (!is_script) {

                    let trans_text = "";

                    if (map_trans["scenario"][tobj.pm.val]) {
                        trans_text = map_trans["scenario"][tobj.pm.val];
                        tobj.pm.val = trans_text;
                        array_s[i] = tobj;
                    }

                }

            } else if (tobj.name === "chara_new") {

                if (!TYRANO.kag.stat.charas[tobj["pm"]["name"]]) {
                    TYRANO.kag.stat.charas[tobj["pm"]["name"]] = tobj["pm"];
                }

                if (tobj["pm"]["jname"]) {
                    if (map_charas[tobj["pm"]["jname"]]) {
                        tobj["pm"]["jname"] = map_charas[tobj["pm"]["jname"]];
                    }
                }

                array_s[i] = tobj;

            } else if (tobj.name === "chara_ptext") {

                if (map_charas && tobj["pm"]["name"] != "") {

                    /*
                    console.log("gggggggg");
                    console.log(map_charas);
                    console.log(TYRANO.kag.stat.charas);
                    */

                    //キャラ名指定の場合はこうなる
                    if (TYRANO.kag.stat.charas[tobj["pm"]["name"]] && map_charas[TYRANO.kag.stat.charas[tobj["pm"]["name"]].jname]) {

                        TYRANO.kag.stat.charas[tobj["pm"]["name"]].jname = map_charas[TYRANO.kag.stat.charas[tobj["pm"]["name"]].jname];

                    } else {

                        if (TYRANO.kag.stat.charas[tobj["pm"]["name"]]) {

                            //キャラクター登録済みでjnameが設定されていない場合。nameに日本語を使ってるケースとか
                            //ここはそのままでいいのでは？

                        } else if (map_charas[tobj["pm"]["name"]]) {
                            tobj["pm"]["name"] = map_charas[tobj["pm"]["name"]];
                        }
                    }

                    array_s[i] = tobj;
                }

            } else {

                if (map_trans["tag"] && map_trans["tag"][tobj.name]) {

                    //翻訳対象のタグだった場合
                    let pm = tobj["pm"];
                    for (let key in pm) {

                        if (map_trans["tag"][tobj.name][key]) {
                            if (map_trans["tag"][tobj.name][key][pm[key]]) {
                                array_s[i]["pm"][key] = map_trans["tag"][tobj.name][key][pm[key]];
                            }
                        }

                    }
                }

            }

        }

        return array_s;

    };


    //first.ks の初期化

    (async () => {

        let tmp_result = { array_s: TYRANO.kag.ftag.array_tag };
        tmp_result = await trans_text(tmp_result);
        TYRANO.kag.ftag.array_tag = tmp_result.array_s;

        TYRANO.kag.layer.showEventLayer();

    })();

    //インターバルを実行して画像を監視する
    setInterval(() => {

        if (TYRANO.kag.stat._lang_img) {

            //console.log(TYRANO.kag.stat._lang_img);
            //ゲーム画像内のimgタグを全部もってくる
            $(".tyrano_base").find("img").each((index, img) => {

                let j_img = $(img);
                for (const key in TYRANO.kag.stat._lang_img) {
                    if (j_img.attr("src").indexOf(key) != -1) {
                        if (!j_img.attr("data-tippy-content")) {
                            j_img.attr("data-tippy-content", TYRANO.kag.stat._lang_img[key]);
                            let obj = tippy(j_img.get(0), {
                                //followCursor: true,
                                //delay:0,
                                //animation:"shift-away-extreme",
                            });

                            //if($.userenv()!="pc"){
                            obj.show();
                            //}

                            break;
                        } else {

                        }
                    }
                }

            });

        }


    }, 1000);

    //文字サイズの調整用
    setInterval(() => {

        const j_outer_message = TYRANO.kag.getMessageOuterLayer();
        const j_inner_message = TYRANO.kag.getMessageInnerLayer();

        let game_height = parseInt(TYRANO.kag.config.scHeight);
        let game_width = parseInt(TYRANO.kag.config.scWidth);

        let inner_height = parseInt(j_inner_message.css("height"));
        let inner_width = parseInt(j_inner_message.css("width"));

        let inner_top = parseInt(j_inner_message.css("top"));
        let inner_left = parseInt(j_inner_message.css("left"));
        let inner_margin_top = parseInt(j_inner_message.css("padding-top"));
        let inner_margin_left = parseInt(j_inner_message.css("padding-left"));

        //日本語以外のときは縦書き廃止
        //if(target_lang=="EN"){
        TYRANO.kag.stat.vertical = "false";
        if (j_inner_message.find("p").hasClass("vertical_text")) {
            j_inner_message.find("p").removeClass("vertical_text");
        }
        //}


        let sum_inner = inner_height + inner_top + inner_margin_top;
        let sum_inner_width = inner_width + inner_left + inner_margin_left;


        if (game_height < sum_inner) {

            let a = game_height - inner_top - inner_margin_top;
            j_inner_message.css("height", a);

            let b = game_height - parseInt(j_outer_message.css("top"));
            j_outer_message.css("height", b);

        }

        //console.log(game_width);

        if (game_width < sum_inner_width) {

            let a = sum_inner_width - game_width;
            let b = inner_width - a;

            //let c = game_width - c + inner_left;
            j_inner_message.css("width", b);

            let f = game_width - parseInt(j_outer_message.css("left"));
            j_outer_message.css("width", f);


        }



        // 縦書きかどうか
        const is_vertical = TYRANO.kag.stat.vertical == "true";

        if (is_vertical) return;

        // 縦書きならwidthを、横書きならheightを文章がはみ出ているかどうかの判定に用いる
        const target_property = is_vertical ? "width" : "height";

        // インナーサイズがアウターサイズの8割を超えているようならもう満杯。自動で改ページしてやる
        var limit_height = parseInt(j_outer_message.css(target_property)) - parseInt(j_inner_message.css("padding-top"));
        var current_height = parseInt(j_inner_message.find("p").css(target_property));

        console.log("limit:" + limit_height + ";current:" + current_height);

        if (current_height > limit_height) {

            let cnt = 0;
            while (current_height > limit_height) {
                cnt++;

                let font_size = parseInt(j_inner_message.find(".current_span").css("font-size"));

                font_size = font_size - 0.5;

                j_inner_message.find("span").css("font-size", font_size);

                limit_height = parseInt(j_outer_message.css(target_property)) * 0.8 - parseInt(j_inner_message.css("padding-top"));
                current_height = parseInt(j_inner_message.find("p").css(target_property));

                //console.log("OVER!!!!!!!!!!");
                //console.log("limit:"+limit_height+";current:"+current_height);

                if (font_size < 3 || cnt > 100) {
                    break;
                }

            }
        }

        //キャラクターチェック
        /*
        $(".tyrano_base").find(".tyrano_chara").each((index,obj)=>{
                
            let j_chara = $(obj);
            //クラス名で日本語名がついてるかどうか。hasClass
            //hasClassがあって、なおかつ英語のキャラクター名がついているかどうか。ついていない場合は
                    
        });
        */


    }, 500);

};
