/**
 * @fileOverview sidebar script
 * @name sidebar.js
 * @author tukapiyo <webmaster@filewo.net>
 * @license Mozilla Public License, version 2.0
 */

const FRAMEIDS = [],
      // 要UPDATE options.xhtml
      scaleMin = 50,
      scaleMax = 150;
let bg;

window.addEventListener('load', async () => {
    await waitBackground();
    await waitConfig();
    vivify();
    localization();
    listenConfigChange();
    initDialog();
    initBrowserPanels();
});

window.addEventListener('unload', () => {
    FRAMEIDS.forEach(frameId => {
        // 終了
        bg.FRAMES[frameId].destroy();
        delete bg.FRAMES[frameId];
    });
});

// wait background initialized
const waitBackground = async () => {
    bg = await browser.runtime.getBackgroundPage();
    if (bg) return Promise.resolve();
    return new Promise(resolve => setTimeout(() => { waitBackground().then(resolve); }, 1000));
};

// wait config initialized
const waitConfig = async () => {
    if (bg.config.initialized) return Promise.resolve();
    return new Promise(resolve => setTimeout(() => { waitConfig().then(resolve); }, 1000));
};

// 個別アクション
const vivify = () => {
    $('#popup-webrequestHeaderCleaningAll button').on('click', shownDialog);
    $('.popup-panel .close-dialog').on('click', closeDialog);
    $('.popup-panel .open-option').on('click', openOptionsPage);
};

// ローカライズ
const localization = () => {
    const suffixList = ['', 'title', 'src'];

    for (const suffix of suffixList) {
        const attr = 'data-string' + (suffix ? '-' + suffix : '');
        $('['+attr+']').each(function(i, e) {
            suffix
                ? $(e).attr(suffix, browser.i18n.getMessage($(e).attr(attr)))
                : $(e).text(browser.i18n.getMessage($(e).attr(attr)));
        });
    }
};

// コンフィグ変更検知
function listenConfigChange()
{
    browser.storage.onChanged.addListener((change, area) => {
        if (change.panelSettings) {
            // newValueは初期値が空になる
            const settings = JSON.parse(bg.config.getPref('panelSettings'));
            // パネル削除チェック
            $('.browser-panel:not(.template)').each((i,panel) => {
                if (!settings.some(e => e.id === panel.id))
                    removeBrowserPanel(panel.id);
            });
            settings.forEach((setting, i) => {
                // パネル追加チェック
                if ($('#'+setting.id).length === 0) addBrowserPanel(setting, i);
                // 設定反映
                else updateBrowserPanel(setting);
            });
            // TODO: パネル順序実装したら順序チェック
       }
    });
}

// ダイアログ初期化
function initDialog()
{
    // popup-webrequestHeaderCleaningAll
    if (!bg.config.getPref('popup-webrequestHeaderCleaningAll'))
        showDialog('#popup-webrequestHeaderCleaningAll');
}

// ダイアログ表示
function showDialog(selector)
{
    const $target = $(selector).fadeIn();
    $target.siblings($target.attr('data-veil')).fadeIn();
}

// ダイアログ表示済み
function shownDialog(e)
{
    const pref = $(e.target).closest('.popup-panel').attr('id');
    bg.config.setPref(pref, true);
}

// ダイアログを閉じる
function closeDialog(e)
{
    const $target = $(e.target).closest('.popup-panel').fadeOut();
    $target.siblings($target.attr('data-veil')).fadeOut();
}

// 設定ページを開く
function openOptionsPage(e)
{
    closeDialog(e);
    browser.runtime.openOptionsPage();
}

// UI初期化
function initBrowserPanels()
{
    const settings = JSON.parse(bg.config.getPref('panelSettings'));
    settings.forEach(addBrowserPanel);
}

// ブラウザーフレームを追加
function addBrowserPanel(panelSetting, position)
{
    // 履歴管理
    const manageHistory = bg.config.getPref('manageHistory');
    // パネルを追加
    const $panel = $('.browser-panel.template').clone(true).removeClass('template').attr('id', panelSetting.id);
    // 末尾に追加
    if (!position) $panel.appendTo('#panel-container');
    // positionに挿入
    else $panel.insertAfter($('#panel-container').children().eq(position-1));

    const iframe = $panel.find('iframe.browser')[0];
    const frameId = browser.runtime.getFrameId(iframe);
    $panel.attr('data-frameid', frameId);
    $panel.attr('data-manage-history', manageHistory);

    FRAMEIDS.push(frameId);
    // background script
    bg.FRAMES[frameId] = new frameUI($panel);
    // settings
    updateBrowserPanel(panelSetting);
}

// ブラウザーフレームの更新
function updateBrowserPanel(panelSetting)
{
    const $panel  = $('#'+panelSetting.id),
          frameId = parseInt($panel.attr('data-frameid'));

    // settings
    bg.FRAMES[frameId].height = panelSetting.height;
    bg.FRAMES[frameId].scale = panelSetting.scale;
}

// ブラウザーフレームを削除
function removeBrowserPanel(panelId)
{
    const $panel = $('#'+panelId),
          frameId = parseInt($panel.attr('data-frameid'));

    // パネルを削除
    $panel.remove();

    const myidx = FRAMEIDS.indexOf(frameId);
    FRAMEIDS.splice(myidx, 1);
    // 終了
    bg.FRAMES[frameId].destroy();
    delete bg.FRAMES[frameId];
}

// 全フレーム操作（loading）
function loadingAllPanel(bool)
{
    const callerFrameId = this._frameId;
    FRAMEIDS.forEach(frameId => {
        if (callerFrameId === frameId) return;
        bg.FRAMES[frameId].loading2(bool);
    });
}

// 全フレーム操作（navigation）
function navigationAllPanel(dir)
{
    const callerFrameId = this._frameId;
    FRAMEIDS.forEach(frameId => {
        if (callerFrameId === frameId) return;
        bg.FRAMES[frameId].navigation2(dir);
    });
}

class frameUI {
    constructor($panel) {
        this._port             = undefined;
        this._$panel           = $panel;
        this._frameId          = parseInt($panel.attr('data-frameid'));
        this._subframeIds      = [];
        this._$iframe          = $panel.find('iframe.browser');
        this._iframeWindow     = this._$iframe[0].contentWindow;
        this._$handler         = $panel.find('.browser-panel-handler');
        this._$menuContainer   = $panel.find('.menu-container');
        this._$scale           = $panel.find('.scale');
        this._$changeHomePanel = $panel.find('.popup-changeHomePanel');
        this._url              = '';
        this._lastUrl          = '';
        this._history          = { index : -1,  urls : [] };
        this._navigation       = 'none'; // none, prev, next, refresh

        // ナビゲーションボタン
        this._$prevButton    = $panel.find('button.prev');
        this._$nextButton    = $panel.find('button.next');
        this._$homeButton    = $panel.find('button.home');
        this._$refreshButton = $panel.find('button.refresh');

        // ボタンイベント
        this._$prevButton.on('click', () => { this.prev(); });
        this._$nextButton.on('click', () => { this.next(); });
        this._$homeButton.on('click', () => { this.home(); });
        this._$refreshButton.on('click', () => { this.refresh(); });
        $panel.find('button.run').on('click', () => { this.run(); });
        $panel.find('button.menu').on('click', () => { this.menu(); });
        $panel.find('.panel-veil').on('click', () => { this.panelVeil(); });
        $panel.find('button.scale-minus').on('click', e => { this.scaleMinus(e); });
        $panel.find('button.scale-plus').on('click', e => { this.scalePlus(e); });
        $panel.find('button.scale').on('click', e => { this.scaleReset(e); });
        $panel.find('button.open-option').on('click', () => { this.openOption(); });
        $panel.find('button.open-tab').on('click', () => { this.openTab(); });
        $panel.find('button.change-home').on('click', () => { this.openChangeHomePanel(); });
        $panel.find('button.reset-height').on('click', () => { this.resetPanelHeight(); });
        $panel.find('button.add-panel').on('click', () => { this.addPanel(); });
        $panel.find('button.close-panel').on('click', () => { this.closePanel(); });
        $panel.find('.popup-changeHomePanel .use-now-location').on('click', () => { this.useNowLocation(); });
        $panel.find('.popup-changeHomePanel .apply-dialog').on('click', () => { this.updateHome(); });

        // アドレスバー
        $panel.find('.textbox.address').on('keypress', e => {
            e.originalEvent.key === 'Enter' && this.run();

        });
        // リサイザー
        $panel.find('.browser-panel-handler')
            .on('mousedown', () => { this.mousedownHandler(); })
            .on('mousemove', (e) => { this.mousemoveHandler(e); })
            .on('mouseup mouseout', () => { this.mouseupHandler(); });
        // 読み込まれないURL対応
        this._$iframe.on('load', () => {
            try {
                const address = this._iframeWindow.location.href;
                // 履歴管理モード
                if (this.manageHistory) {
                    // 履歴管理
                    switch (this.navigation) {
                    case 'prev':
                        this.prevHistory();
                        break;
                    case 'next':
                        this.nextHistory();
                        break;
                    default:
                        // 新規ページ遷移
                        this.pushHistory(address);
                    }
                    this.navigation = 'none';
                }
                // URL変更
                this.address = address;
                this.location = address;
            }
            catch {}
        });

        this.loadingAllPanel = loadingAllPanel.bind(this);
        this.navigationAllPanel = navigationAllPanel.bind(this);

        // webrequestイベント
        browser.webRequest.onBeforeRequest.addListener(
            (details) => { this.webrequestBeforeRequest(details); },
            { urls : ['<all_urls>' ], types : ['sub_frame' ], tabId : -1 }
        );
        browser.webRequest.onHeadersReceived.addListener(
            (details) => { this.webrequestHeadersReceived(details); },
            { urls : ['<all_urls>' ], types : ['sub_frame' ], tabId : -1 },
            ['responseHeaders', 'blocking']
        );
        browser.webRequest.onCompleted.addListener(
            (details) => { this.webrequestCompleted(details); },
            { urls : ['<all_urls>' ], types : ['sub_frame' ], tabId : -1 },
            ['responseHeaders']
        );
        browser.webRequest.onErrorOccurred.addListener(
            (details) => { this.webrequestErrorOccured(details); },
            { urls : ['<all_urls>' ], types : ['sub_frame' ], tabId : -1 }
        );

        // ホームページ
        this.home();
    }

    // アドレスバー更新
    set address(address) {
        this._$panel.find('.address').val(address);
    }
    // アドレスバー取得
    get address() {
        return this._$panel.find('.address').val();
    }
    // 表示中ロケーション更新
    set location(url) {
        this._url = url;
    }
    // 表示中ロケーション
    get location() {
        return this._url;
    }
    // 読み込み中設定
    set loading(bool) {
        this.loading2(bool);

        // ブラウザ標準モード
        if (!this.manageHistory) {
            this.loadingAllPanel(bool);
        }
    }
    // 読み込み中取得
    get loading() {
        return this._$panel.attr('data-loading') === 'true';
    }
    // 読み込み中ステータス更新
    loading2(bool) {
        this._$panel.attr('data-loading', bool.toString());
        this._$prevButton.prop('disabled', bool);
        this._$nextButton.prop('disabled', bool);
    }
    // 履歴管理取得
    get manageHistory() {
        return this._$panel.attr('data-manage-history') === 'true';
    }
    // ナビゲーション中設定
    set navigation(dir) {
        this.navigation2(dir);

        // ブラウザ標準モード
        if (!this.manageHistory) {
            this.navigationAllPanel(dir);
        }
    }
    // ナビゲーション中取得
    get navigation() {
        return this._navigation;
    }
    // ナビゲーションステータス更新
    navigation2(dir) {
        this._navigation = dir;
        this._$prevButton.prop('disabled', dir !== 'none');
        this._$nextButton.prop('disabled', dir !== 'none');
    }
    // 拡大率
    set scale(ratio) {
        const scale = (ratio || 100) / 100;
        const borderWidth = 1;
        const borderRadius = 8;
        this._$iframe.css({
            transform    : `scale(${scale})`,
            width        : `${100/scale}%`,
            height       : `${100/scale}%`,
            borderRadius : `${borderRadius/scale}px`
        });
        this._$scale.text(ratio || 100);
    }
    // パネル高さ
    set height(height) {
        if (height)
            this._$panel.css({height : height, flex : 'unset'});
        // リセット
        else
            this._$panel.css({flex : '1', height : ''});
    }
    // 設定
    set config(setting) {
        const settings = JSON.parse(bg.config.getPref('panelSettings'));
        const i = settings.findIndex(e => e.id === this._$panel[0].id);
        settings[i] = setting;
        bg.config.setPref('panelSettings', JSON.stringify(settings));
    }
    // 設定取得
    get config() {
        const settings = JSON.parse(bg.config.getPref('panelSettings'));
        return settings.filter(e => e.id === this._$panel[0].id)[0];
    }
    // アドレスバー更新後読み込み
    addressLoad(address) {
        this.address = address;
        this.load(address);
    }
    // 読み込み
    load(address) {
        this.lastUrl = address;
        this._iframeWindow.location.href = address;
    }
    // 履歴管理（追加）
    pushHistory(url, type) {
        // URLが同じ場合は履歴追加せずタイプのみ更新
        if (this.location && new URL(this.location).href === new URL(url).href) {
            this._history.urls[this._history.index].type = type;
            return;
        }

        const i = ++this._history.index;
        this._history.urls.splice(i, Infinity, { url : url, type : type });
    }
    // 履歴管理（変更）
    replaceHistory(url) {
        if (this._history.index <= 0) return;
        const i    = this._history.index,
              type = this._history.urls[i].type;
        this._history.urls.splice(i, 1, { url : url, type : type });
    }
    // 履歴管理（戻る）
    prevHistory() {
        if (this._history.index <= 0) return undefined;
        const i = --this._history.index;
        return this._history.urls[i].url;
    }
    // 履歴管理（次へ）
    nextHistory() {
        if (this._history.index >= this._history.urls.length-1) return undefined;
        const i = ++this._history.index;
        return this._history.urls[i].url;
    }
    // 履歴管理（取得）
    getHistory(av) {
        const ti = this._history.index + av;
        if (this._history.urls[ti]) return this._history.urls[ti];
        else return undefined;
    }

    // 戻るボタン
    prev() {
        if (this.navigation !== 'none') return;

        // ブラウザ標準モード
        if (!this.manageHistory) {
            // 戻る
            history.back();
        }
        // 履歴管理モード
        else {
            const prevUrl = this.getHistory(-1);
            // 履歴なし
            if (!prevUrl) return;
            if (prevUrl.type === 'error') {
                this.prevHistory();
                this.navigation = 'none';
                this.address = prevUrl.url;
                this.location = prevUrl.url;
            }
            else {
                this.navigation = 'prev';
            }
            this.load(prevUrl.url);
        }
    }
    // 次へボタン
    next() {
        if (this.navigation !== 'none') return;

        // ブラウザ標準モード
        if (!this.manageHistory) {
            // 進む
            history.forward();
        }
        // 履歴管理モード
        else {
            const nextUrl = this.getHistory(1);
            // 履歴なし
            if (!nextUrl) return;
            if (nextUrl.type === 'error') {
                this.nextHistory();
                this.navigation = 'none';
                this.address = nextUrl.url;
                this.location = nextUrl.url;
            }
            else {
                this.navigation = 'next';
            }
            this.load(nextUrl.url);
        }
    }
    // ホームボタン
    home() {
        this.address = this.config.home;
        this.run();
    }
    // 再読込・中断ボタン
    refresh(cancel) {
        // 中断
        if (cancel || this.loading) {
            // URLが同じ場合 indexは変わらない（pushHistoryと連動）
            if (this.location && new URL(this.location).href === new URL(this.lastUrl).href)
                this._iframeWindow.location.href = 'about:blank?' + this._history.index;
            // URLが異なる場合 indexが増える
            else
                this._iframeWindow.location.href = 'about:blank?' + (this._history.index + 1);
            this.loading = false;
        }
        // 再読み込み
        else {
            this.navigation = 'refresh';
            this.addressLoad(this.location);
        }
    }
    // 実行ボタン
    run() {
        let url = this.address;
        if (!url) return;
        if (!/^\w+:\/\//.test(url) && !/^about:/.test(url))
            url = (bg.config.getPref('appendHttps') ? 'https://' : 'http://') + url;
        this.addressLoad(url);
    }
    // メニューボタン
    menu() {
        this._$menuContainer.fadeToggle();
        this._$menuContainer.siblings('.panel-veil').fadeToggle();
    }
    // パネルveil
    panelVeil() {
        this._$menuContainer.fadeOut();
        this._$changeHomePanel.fadeOut();
        this._$menuContainer.siblings('.panel-veil').fadeOut();
    }
    // 縮小
    scaleMinus(e) {
        e.preventDefault();
        e.stopPropagation();
        const setting = this.config;
        const now = parseInt(this._$scale.text());
        if (now >= scaleMin && now <= scaleMax) {
            let next = parseInt((now -1) / 10) * 10;
            next = next < scaleMin ? scaleMin : next;
            this.scale = next;
            setting.scale = next;
        }
        // 100%
        else {
            this.scale = 100;
            setting.scale = 100;
        }
        // 設定値保存
        this.config = setting;
    }
    // 拡大
    scalePlus(e) {
        e.preventDefault();
        e.stopPropagation();
        const setting = this.config;
        const now = parseInt(this._$scale.text());
        if (now >= scaleMin && now <= scaleMax) {
            let next = parseInt((now +11) / 10) * 10;
            next = next > scaleMax ? scaleMax : next;
            this.scale = next;
            setting.scale = next;
        }
        // 100%
        else {
            this.scale = 100;
            setting.scale = 100;
        }
        // 設定値保存
        this.config = setting;
    }
    // 拡大率リセット
    scaleReset(e) {
        e.preventDefault();
        e.stopPropagation();
        const setting = this.config;
        this.scale = 100;
        setting.scale = 100;
        // 設定値保存
        this.config = setting;
    }
    // オプション
    openOption() {
        this._$menuContainer.fadeOut();
        this._$menuContainer.siblings('.panel-veil').fadeOut();
        browser.runtime.openOptionsPage();
    }
    // タブで開く
    openTab() {
        this._$menuContainer.fadeOut();
        this._$menuContainer.siblings('.panel-veil').fadeOut();
        browser.tabs.create({ url : this.location });
    }
    // ホームページ変更
    openChangeHomePanel() {
        this._$menuContainer.fadeOut();
        this._$changeHomePanel.fadeIn();
        this._$changeHomePanel.find('.homeURL').val(this.config.home);
    }
    // ブラウザフレーム高さリセット
    resetPanelHeight() {
        this._$menuContainer.fadeOut();
        this._$menuContainer.siblings('.panel-veil').fadeOut();
        this.height = null;

        // 設定値保存
        const setting = this.config;
        setting.height = null;
        this.config = setting;
    }
    // パネル追加
    addPanel() {
        this._$menuContainer.fadeOut();
        this._$menuContainer.siblings('.panel-veil').fadeOut();

        const settings = JSON.parse(bg.config.getPref('panelSettings'));
        const setting = {
            id     : Date.now().toString(), // IDはUNIX時間（通常操作では重複しない）
            home   : bg.config.getPref('homeURL'),
            height : null,
            scale  : bg.config.getPref('defaultScale')
        };

        // 自パネルの場所
        const myidx = settings.findIndex(e => e.id === this._$panel[0].id);
        // パネル追加
        settings.splice(myidx + 1, 0, setting);
        bg.config.setPref('panelSettings', JSON.stringify(settings));
    }
    // パネル削除
    closePanel() {
        this._$menuContainer.fadeOut();
        this._$menuContainer.siblings('.panel-veil').fadeOut();

        const settings = JSON.parse(bg.config.getPref('panelSettings'));
        // 自パネルの場所
        const myidx = settings.findIndex(e => e.id === this._$panel[0].id);
        // 最初のパネルは削除不可、負の値は不正
        if (myidx <= 0) return;
        // パネル削除
        settings.splice(myidx, 1);
        bg.config.setPref('panelSettings', JSON.stringify(settings));
    }
    // 現在のURLを入力
    useNowLocation() {
        this._$changeHomePanel.find('.homeURL').val(this.location);
    }
    // ホームページを更新
    updateHome() {
        this._$changeHomePanel.fadeOut();
        this._$menuContainer.siblings('.panel-veil').fadeOut();
        // 設定値保存
        const setting = this.config;
        setting.home = this._$changeHomePanel.find('.homeURL').val();
        this.config = setting;
    }
    // ブラウザフレーム高さ調整：ドラッグ開始
    mousedownHandler() {
        this._$handler.addClass('resizing');
        if (this._$panel[0].style.height && this._$panel[0].style.height.endsWith('%')) {
            const percent = parseFloat(this._$panel[0].style.height);
            this.height = parseInt(document.body.clientHeight * percent / 100) + 'px';
        }
    }
    // ブラウザフレーム高さ調整：マウス移動
    mousemoveHandler(e) {
        // リサイズ
        if (this._$handler.hasClass('resizing')) {
            const before = parseInt(this._$panel[0].style.height) || parseInt(this._$panel.outerHeight());
            this.height = (before + e.originalEvent.movementY).toString() + 'px';
        };
    }
    // ブラウザフレーム高さ調整：ドラッグ終了
    mouseupHandler() {
        if (this._$panel[0].style.height && this._$panel[0].style.height.endsWith('px')) {
            const pixel = parseInt(this._$panel[0].style.height);
            this.height = (pixel / document.body.clientHeight * 100).toString() + '%';

            // 設定値保存
            const setting = this.config;
            setting.height = this._$panel[0].style.height;
            this.config = setting;
        }
        this._$handler.removeClass('resizing');
    }

    // webrequestイベント（リクエスト前）
    webrequestBeforeRequest(details) {
        if (details.frameId === this._frameId) {
            this.loading = true;
        }
    }
    // webrequestイベント（ヘッダー受信時）
    webrequestHeadersReceived(details) {
        if (details.frameId === this._frameId) {
            if (details.statusCode < 200 || details.statusCode >= 300) return true;
            // ファイルダウンロード時の挙動
            const ctHeader = details.responseHeaders.filter(h => h.name.toLowerCase() === 'content-type');
            if (ctHeader.length === 0 || !/text\/html/i.test(ctHeader[0].value)) {
                // 中止
                this.refresh(true);
                // タブで開く
                browser.tabs.create({ url : details.url });

                // 可能な限りheaders改変
                const exClHeader = details.responseHeaders.filter(h => h.name.toLowerCase() !== 'content-length');
                exClHeader.push({ name : 'content-length', value : '0' });
                return exClHeader;
            }
        }
        return true;
    }
    // webrequestイベント（完了時）
    webrequestCompleted(details) {
        if (details.frameId === this._frameId) {
            // 履歴管理
            switch (this.navigation) {
            case 'prev':
                this.prevHistory();
                break;
            case 'next':
                this.nextHistory();
                break;
            default:
                // 新規ページ遷移
                this.pushHistory(details.url);
            }
            this.navigation = 'none';
            // URL変更
            this.address = details.url;
            this.location = details.url;
        }
    }
    // webrequestイベント（失敗時）
    webrequestErrorOccured(details) {
        if (details.frameId === this._frameId) {
            this.loading = false;
            // 履歴管理
            switch (this.navigation) {
            case 'prev':
                this.prevHistory();
                break;
            case 'next':
                this.nextHistory();
                break;
            default:
                // 新規ページ遷移
                this.pushHistory(details.url, 'error');
            }
            this.navigation = 'none';
            // URL変更
            this.address = details.url;
            this.location = details.url;
        }
    }

    // content-script loaded
    contentLoaded(message) {
        this.loading = false;
        // 履歴管理
        switch (this.navigation) {
        case 'prev':
            this.prevHistory();
            break;
        case 'next':
            this.nextHistory();
            break;
        default:
            // 新規ページ遷移
            this.pushHistory(message.data.url);
        }
        this.navigation = 'none';
        // URL変更
        this.address = message.data.url;
        this.location = message.data.url;
    }
    // content-script url_change
    contentUrlChanged(message) {
        if (!message.data.spa) return;
        switch (message.data.type) {
        case 'push':
            // 履歴管理
            this.pushHistory(message.data.url, 'navigation');
            // URL変更
            this.address = message.data.url;
            this.location = message.data.url;
            break;
        case 'replace':
            // 履歴管理
            this.replaceHistory(message.data.url);
            // URL変更
            this.address = message.data.url;
            this.location = message.data.url;
            break;
        case 'traverse':
            // 戻る
            if (message.data.dest < 0) {
                this.prevHistory();
                this.navigation = 'none';
            }
            // 次へ
            else if (message.data.dest > 0) {
                this.nextHistory();
                this.navigation = 'none';
            }
            // URL変更
            this.address = message.data.url;
            this.location = message.data.url;
            break;
        }
    }

    // 子フレーム管理
    addFrameId(frameId, parentId) {
        frameId  = parseInt(frameId);
        parentId = parseInt(parentId);
        // parentIdが存在するか
        if (this.showFrameIds().includes(parentId)) {
            // 既に存在する
            if (this.showFrameIds().includes(frameId)) return false;
            // 追加
            this._subframeIds.push(frameId);
            return true;
        }
        return false;
    }
    deleteFrameId(frameId) {
        frameId = parseInt(frameId);
        // frameIdが存在するか
        let i = this._subframeIds.indexOf(frameId);
        if (i >= 0) {
            this._subframeIds.splice(i, 1);
            return true;
        }
        return false;
    }
    showFrameIds() {
        return [this._frameId, this._subframeIds].flat(1);
    }

    // 終了
    destroy() {
        browser.webRequest.onBeforeRequest.removeListener(this.webrequestBeforeRequest);
        browser.webRequest.onHeadersReceived.removeListener(this.webrequestHeadersReceived);
        browser.webRequest.onCompleted.removeListener(this.webrequestCompleted);
        browser.webRequest.onErrorOccurred.removeListener(this.webrequestErrorOccured);
    }
};
