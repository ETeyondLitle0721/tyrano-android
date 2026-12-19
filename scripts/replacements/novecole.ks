
;エンブレム取得。
[macro name="give_emblem"]

[iscript]

function give_emb(url,emb_id,pid){
	//配置する場所を設定。
	if(!mp.width){mp.width=500};
	if(!mp.height){mp.height=400};
	if(!mp.left){mp.left=200};
	if(!mp.top){mp.top=100};
	
	var html = '<div style="z-index:999999999999;position:absolute;width:100%;height:100%;background:rgba(45,45,45, 0.5);">';
	html +='<div style="position:absolute;" class="inner_frame">';
	html +='<a class="emblem_close_button" style="z:index:999999;cursor:pointer;color:#777; font-size:36px;position:absolute;right:5px;text-decoration: none;text-shadow: 0 1px 0 #fff;top:5px;">✖</a>';
	html +='<iframe name="emb_frame" style="width:100%;height:100%;" src="" frameborder="0" scrolling="no" ></iframe>';
	html +='</div>';
	html +='</div>';
	
	var j_emb = $(html);
	j_emb.find(".inner_frame").css({
		width:mp.width,
		height:mp.height,
		left:mp.left,
		top:mp.top
	});
	
	j_emb.find(".emblem_close_button").click(function(){
		j_emb.remove();
	});

	$("#tyrano_base").prepend(j_emb);
	
	var j_form = $('<form method="post" action="'+url+'" target="emb_frame"  ></form>');
	j_form.append('<input type="hidden" name="emb_id" value="'+emb_id+'" />');
	j_form.append('<input type="hidden" name="pid" value="'+pid+'" />');
	j_form.append('<input type="hidden" name="pjid" value="'+TG.config.projectID+'" />');
	$("body").append(j_form);
	j_form.submit();
	j_form.remove();
	
} // end function 

//非ログイン時
function give_emb_window(url,emb_id,pid){
	
	if($.isNWJS()){
		
		url = url+"?emb_id="+emb_id+"&pid="+pid+"&pjid="+TG.config.projectID;
		var gui = require('nw.gui');
        gui.Shell.openExternal(url);
        
	}else{
		// Android: hand the POST fields to the native bridge. Native code asks
		// for confirmation, then opens the external browser through a one-time
		// localhost form page so the browser can submit the original POST data.
		if(window.RequestBridge && typeof window.RequestBridge.postMessage === "function"){
			window.RequestBridge.postMessage(JSON.stringify({
				url: url,
				method: "POST",
				data: {
					emb_id: String(emb_id),
					pid: String(pid),
					pjid: String(TG.config.projectID)
				}
			}));
		}else{
			// Keep the original browser behavior for non-Android environments.
			window.open("","emb_frame");
			var j_form = $('<form method="post" action="'+url+'" target="emb_frame"></form>');
			j_form.append('<input type="hidden" name="emb_id" value="'+emb_id+'" />');
			j_form.append('<input type="hidden" name="pid" value="'+pid+'" />');
			j_form.append('<input type="hidden" name="pjid" value="'+TG.config.projectID+'" />');
			$("body").append(j_form);
			j_form.submit();
			j_form.remove();
		}
	}
	
	
}

var url = 'https://novelgame.jp/emb/give';

var emb_id = mp.id; 
var pid = mp.pid;

//V4.x
if($.isNWJS()){
		
		url = url+"?emb_id="+emb_id+"&pid="+pid+"&pjid="+TG.config.projectID;
		var gui = require('nw.gui');
        gui.Shell.openExternal(url);
		
//V5.x V6.x
}else if(navigator.userAgent.indexOf("TyranoErectron")!=-1){
	 	
	 	url = url+"?emb_id="+emb_id+"&pid="+pid+"&pjid="+TG.config.projectID;
		
		if(window.studio_api){
			//V6
			var shell = window.studio_api.shell;
        	shell.openExternal(url);
			
		}else{
			//V5
			var shell = require("electron").shell;
        	shell.openExternal(url);
		}
	
	 	
}else{
	const queryString = window.location.search;
	const params = new URLSearchParams(queryString);
	const target_lang = (params.get('lang') || "JA").toUpperCase();

	var map_emblem_found = {
		"EN": "Emblem Found! (Redirects to an external website)",
		"ZH-HANS": "发现了徽章！（将跳转至外部网站）",
		"ZH-HANT": "發現了徽章！（將跳轉至外部網站）",
		"KO": "엠블럼을 발견했습니다! (외부 웹사이트로 이동합니다)",
		"RU": "Эмблема найдена! (Переход на внешний сайт)",
		"DE": "Emblem gefunden! (Leitet zu einer externen Website weiter)",
		"FR": "Emblème trouvé ! (Redirection vers un site externe)",
		"ES": "¡Emblema encontrado! (Redirige a un sitio web externo)",
		"PT-BR": "Emblema encontrado! (Redireciona para um site externo)",
		"JA": "エンブレムを見つけました！（外部サイトへ移動します）"
	};
	
	$.ajax({
	  type: 'GET',
	  url: 'https://novelgame.jp/emb/check_login',
	  dataType: 'jsonp',
	  jsonpCallback: 'novecole',
	  success: function(json){
	  	
	  	if(json.status !="success"){
	  		return;
	  	}
	  	
	  	var is_login = json.data.is_login;
	  	if(is_login=="true"){
	    	give_emb(url,mp.id,mp.pid);
	    }else{
	    	if(window.RequestBridge && typeof window.RequestBridge.postMessage === "function"){
	    		// Android shows the native confirmation with the exact destination URL.
	    		give_emb_window(url,mp.id,mp.pid);
	    	}else{
	    		$.alert(map_emblem_found[target_lang],function(){
	    			// Non-Android browser: keep the original confirmation behavior.
	    			give_emb_window(url,mp.id,mp.pid);
	    		});
	    	}
	    }
	  },
	  error:function(){
	  	return false;
	  }
	  
	});

}

[endscript]

[endmacro]