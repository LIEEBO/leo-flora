const { SUPABASE_URL, getServiceKey, supabaseRest } = require('./_lib/supabase');
const { verifyCatalogRequest, clearCatalogCookie } = require('./_lib/catalog_auth');
const { extractClientIp, isRequestBlocked } = require('./_lib/security');

const SHOWROOM_DATA = {"orchids":[{"sku":"H001652","name":"9-Head Phalaenopsis","size":"1m","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001652.webp"},{"sku":"H002672","name":"Real Touch Phalaenopsis Orchid\n2&4","size":"105cm","mat":"Real-Touch PU","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H002672.webp"},{"sku":"H004230","name":"Real Touch 9-Head Phalaenopsis","size":"100cm","mat":"Real-Touch PU","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004230.webp"},{"sku":"H004989","name":"9-Head Phalaenopsis","size":"100cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004989.webp"},{"sku":"H005372","name":"Medium Orchid Leaf\n11 Leaves","size":"36cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H005372.webp"},{"sku":"H006145","name":"Artificial Flower (蕙兰半圈)","size":"48cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H006145.webp"},{"sku":"H006954","name":"2-Head Phalaenopsis","size":"55cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H006954.webp"},{"sku":"H006982","name":"6-Head Cymbidium Orchid","size":"70cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H006982.webp"},{"sku":"H007214","name":"9-Head Phalaenopsis","size":"95cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H007214.webp"},{"sku":"H007217","name":"Phalaenopsis","size":"28cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H007217.webp"},{"sku":"H002673","name":"Real Touch Phalaenopsis","size":"105","mat":"Export-Grade Silk & PE","occ":[],"img":"https://img.leofaux.com/products/H002673.webp"},{"sku":"H001560","name":"Orchid","size":"80cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H001560.webp"},{"sku":"H004721","name":"Phalaenopsis Flower Head","size":"11cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004721.webp"},{"sku":"H005518","name":"5-Head Artificial Flower (5叉泰国兰)","size":"93cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Wedding"],"img":"https://img.leofaux.com/products/H005518.webp"},{"sku":"H005874","name":"Small Orchid Leaf","size":"20cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H005874.webp"},{"sku":"H005876","name":"Large Orchid Leaf","size":"25cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H005876.webp"},{"sku":"H005917","name":"12-Head Phalaenopsis","size":"32.5cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H005917.webp"},{"sku":"H006407","name":"6-Head Phalaenopsis Orchid","size":"72cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H006407.webp"},{"sku":"H007215","name":"9-Head Phalaenopsis","size":"70cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H007215.webp"},{"sku":"H007223","name":"Artificial Branch (单枝蕙兰)","size":"72cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H007223.webp"},{"sku":"H007366","name":"Single Stem Oncidium Orchid","size":"105cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H007366.webp"},{"sku":"H007380","name":"4-Branch Orchid","size":"80cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H007380.webp"},{"sku":"H007386","name":"5-Branch Long Orchid Wall Hanging","size":"125cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H007386.webp"},{"sku":"H001351","name":"Phalaenopsis","size":"60cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H001351.webp"}],"single":[{"sku":"H000429","name":"3-Head Rose","size":"95cm","mat":"Silk Fabric","occ":["Wedding"],"img":"https://img.leofaux.com/products/H000429.webp"},{"sku":"H001577","name":"3-Head Rose","size":"100cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H001577.webp"},{"sku":"H001671","name":"Phalaenopsis Leaves","size":"22cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H001671.webp"},{"sku":"H001781","name":"3-Head Sunflower","size":"65cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Spring Summer"],"img":"https://img.leofaux.com/products/H001781.webp"},{"sku":"H001883","name":"Artificial Flower (特长飞燕草)","size":"130cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001883.webp"},{"sku":"H002197","name":"3-Head Artificial Flower (3头玉兰)","size":"70cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H002197.webp"},{"sku":"H002669","name":"9-Head Cymbidium Orchid","size":"82cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H002669.webp"},{"sku":"H002716","name":"Dahlia","size":"88cm","mat":"Silk Fabric","occ":["Home Décor","Spring Summer"],"img":"https://img.leofaux.com/products/H002716.webp"},{"sku":"H002721","name":"Artificial Flower (大爪菊)","size":"64cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H002721.webp"},{"sku":"H002726","name":"Dahlia","size":"78cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H002726.webp"},{"sku":"H002849","name":"Artificial Flower (芙蓉)","size":"65cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H002849.webp"},{"sku":"H002858","name":"Artificial Flower (灯笼果)","size":"100cm","mat":"PE / Latex","occ":["Home Décor","Autumn Harvest"],"img":"https://img.leofaux.com/products/H002858.webp"},{"sku":"H002864","name":"Artificial Flower (凤尾兰)","size":"85cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H002864.webp"},{"sku":"H003046","name":"5-Head Rose","size":"70cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H003046.webp"},{"sku":"H003072","name":"Artificial Flower (蔷薇)","size":"75cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003072.webp"},{"sku":"H003529","name":"Artificial Flower (三头植绒谷穗)","size":"85cm","mat":"Velvet Flocked","occ":["Home Décor","Autumn Harvest"],"img":"https://img.leofaux.com/products/H003529.webp"},{"sku":"H003534","name":"Single-Layer Cherry Blossom","size":"100cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H003534.webp"},{"sku":"H003550","name":"Artificial Flower (单支富贵菊)","size":"65cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H003550.webp"},{"sku":"H003601","name":"Artificial Leaves (单支带叶美蝶兰)","size":"90cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H003601.webp"},{"sku":"H003617","name":"Artificial Branch (长枝单头)","size":"95cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003617.webp"},{"sku":"H003687","name":"5-Head Rose","size":"35","mat":"Velvet Flocked","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003687.webp"},{"sku":"H003695","name":"4-Head Lily Grass Flower","size":"50cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H003695.webp"},{"sku":"H003867","name":"Artificial Flower (两头露莲)","size":"50cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Wedding"],"img":"https://img.leofaux.com/products/H003867.webp"},{"sku":"H003876","name":"4-Head Tulip","size":"100cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H003876.webp"}],"bouquets":[{"sku":"H001760","name":"7-Head Sunflower","size":"30cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Spring Summer"],"img":"https://img.leofaux.com/products/H001760.webp"},{"sku":"H002084","name":"7-Head Carnation","size":"43cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H002084.webp"},{"sku":"H002327","name":"10-Head Rose","size":"30cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H002327.webp"},{"sku":"H002611","name":"9-Head Rose","size":"43cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H002611.webp"},{"sku":"H002776","name":"14-Head Artificial Flower (14头茶苞)","size":"30cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H002776.webp"},{"sku":"H002781","name":"5-Head Artificial Flower (5叉浆布菊)","size":"33cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Spring Summer"],"img":"https://img.leofaux.com/products/H002781.webp"},{"sku":"H002844","name":"7-Head Artificial Flower (7头爪菊)","size":"40cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H002844.webp"},{"sku":"H003074","name":"Artificial Flower (三花二蕾荷花)","size":"60cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003074.webp"},{"sku":"H003543","name":"7-Head Rose","size":"40cm","mat":"Velvet Flocked","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003543.webp"},{"sku":"H003561","name":"6-Head Artificial Flower (6头雪莲花)","size":"30cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H003561.webp"},{"sku":"H003844","name":"18-Head Rose","size":"40cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003844.webp"},{"sku":"H003850","name":"9-Head Rose","size":"45cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003850.webp"},{"sku":"H003866","name":"20-Head Artificial Flower (20头小维菊)","size":"30cm","mat":"Silk Fabric","occ":["Home Décor","Spring Summer"],"img":"https://img.leofaux.com/products/H003866.webp"},{"sku":"H003877","name":"7-Head Lily","size":"30cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H003877.webp"},{"sku":"H003889","name":"Artificial Flower (凤尾花)","size":"32cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H003889.webp"},{"sku":"H003907","name":"Dahlia Bouquet","size":"40cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003907.webp"},{"sku":"H003913","name":"9-Head Rose","size":"39cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003913.webp"},{"sku":"H003982","name":"18-Head Rose","size":"40cm","mat":"Silk Fabric","occ":["Wedding"],"img":"https://img.leofaux.com/products/H003982.webp"},{"sku":"H004004","name":"SX2406","size":"38cm","mat":"Silk Fabric","occ":["Home Décor","Spring Summer"],"img":"https://img.leofaux.com/products/H004004.webp"},{"sku":"H004066","name":"7-Head Sunflower","size":"38cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Spring Summer"],"img":"https://img.leofaux.com/products/H004066.webp"},{"sku":"H004082","name":"Artificial Flower (牵牛花)","size":"62cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004082.webp"},{"sku":"H004093","name":"7-Head Rose","size":"28cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004093.webp"},{"sku":"H004103","name":"5-Head Artificial Flower (5头小6角)","size":"45cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Spring Summer"],"img":"https://img.leofaux.com/products/H004103.webp"},{"sku":"H004122","name":"5-Head Orchid","size":"43cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004122.webp"}],"greenery":[{"sku":"F001046","name":"Artificial Flower","size":"100cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/F001046.webp"},{"sku":"H002137","name":"Real Touch Artificial Leaves (软胶石榴叶长枝)","size":"78cm","mat":"Real-Touch PU","occ":["Home Décor","Autumn Harvest"],"img":"https://img.leofaux.com/products/H002137.webp"},{"sku":"H002618","name":"Artificial Leaves (女真叶)","size":"106cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H002618.webp"},{"sku":"H002846","name":"Artificial Leaves (珊瑚叶)","size":"100cm","mat":"PE / Latex","occ":["Home Décor","Autumn Harvest"],"img":"https://img.leofaux.com/products/H002846.webp"},{"sku":"H003806","name":"12-Head Bamboo","size":"54cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H003806.webp"},{"sku":"H004003","name":"SX2405","size":"39cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004003.webp"},{"sku":"H004009","name":"SX2411","size":"35cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004009.webp"},{"sku":"H004062","name":"Artificial Leaves (单支金钱叶)","size":"50cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004062.webp"},{"sku":"H004179","name":"Small Boston Fern","size":"40cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004179.webp"},{"sku":"H004201","name":"Artificial Flower (6片散尾皮管)","size":"70cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004201.webp"},{"sku":"H004238","name":"Maple Leaves","size":"100cm","mat":"PE / Latex","occ":["Home Décor","Autumn Harvest"],"img":"https://img.leofaux.com/products/H004238.webp"},{"sku":"H004248","name":"7-Head Artificial Leaves (7叉26叶绿植)","size":"70cm","mat":"PE / Latex","occ":["Autumn Harvest"],"img":"https://img.leofaux.com/products/H004248.webp"},{"sku":"H004293","name":"Bamboo Leaves","size":"85cm","mat":"PE / Latex","occ":["Home Décor","Autumn Harvest"],"img":"https://img.leofaux.com/products/H004293.webp"},{"sku":"H004298","name":"Begonia","size":"85cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004298.webp"},{"sku":"H004305","name":"Artificial Leaves (树根小七头春雨叶)","size":"34cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004305.webp"},{"sku":"H004312","name":"Begonia","size":"120cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Wedding"],"img":"https://img.leofaux.com/products/H004312.webp"},{"sku":"H004318","name":"Artificial Flower (1.8米小龟背)","size":"180cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004318.webp"},{"sku":"H004323","name":"9-Head Artificial Leaves (小9头彩芋叶)","size":"30cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004323.webp"},{"sku":"H004328","name":"9-Head Artificial Leaves (小9头斑纹叶)","size":"30cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004328.webp"},{"sku":"H004333","name":"Hydrangea Leaves","size":"48cm","mat":"PE / Latex","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H004333.webp"},{"sku":"H004341","name":"9-Head Artificial Flower (树根大9头)","size":"50cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/products/H004341.webp"},{"sku":"H004346","name":"Artificial Leaves (无丝壁挂春雨叶)","size":"80cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004346.webp"},{"sku":"H004352","name":"Artificial Vine Garland (硬藤紫苏叶)","size":"160cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004352.webp"},{"sku":"H004357","name":"Bamboo Vine Garland","size":"190cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004357.webp"}],"walls":[{"sku":"H001797","name":"40x60cm Ivy Wall Panel","size":"40*60CM","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001797.webp"},{"sku":"H001799","name":"40x60cm Moonseed Leaf Wall Panel","size":"40*60CM","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001799.webp"},{"sku":"H001801","name":"40x60cm Pothos Wall Panel","size":"40*60CM","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001801.webp"},{"sku":"H001803","name":"40x60cm Purple Coleus Wall Panel","size":"40*60CM","mat":"Real-Touch PU","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001803.webp"},{"sku":"H001805","name":"40x60cm Grape Leaf Wall Panel","size":"40*60CM","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001805.webp"},{"sku":"H002235","name":"Cherry Blossom","size":"120cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H002235.webp"},{"sku":"H002410","name":"1x1m Flower Wall Panel","size":"1*1m","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H002410.webp"},{"sku":"H002658","name":"1m x 1m Flower Row","size":"1m*1m","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H002658.webp"},{"sku":"H002796","name":"Maple Leaves","size":"120cm","mat":"PE / Latex","occ":["Home Décor","Autumn Harvest","Wedding"],"img":"https://img.leofaux.com/products/H002796.webp"},{"sku":"H004279","name":"Eucalyptus, Rose & Dahlia Flower Row","size":"40*60cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004279.webp"},{"sku":"H004282","name":"Hydrangea, Rose & Dahlia Flower Row with Grass","size":"40*60cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004282.webp"},{"sku":"H004284","name":"Peony & Hydrangea Flower Row","size":"45*30cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004284.webp"},{"sku":"H004286","name":"Small Rose Flower Row","size":"25*25cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004286.webp"},{"sku":"H005568","name":"30x30cm Flower Panel","size":"30*30cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H005568.webp"},{"sku":"H005846","name":"50x50cm Flower Row","size":"50*50","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H005846.webp"},{"sku":"H006936","name":"22-Head Rose Flower Panel","size":"40*60","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H006936.webp"},{"sku":"H001256","name":"Artificial Flower (原色草坪片)","size":"1*3m","mat":"PE / Latex","occ":["Events & Arch","Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H001256.webp"},{"sku":"H001342","name":"Artificial Flower (50*50小花草皮)","size":"50*50","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001342.webp"},{"sku":"H003811","name":"Artificial Flower (太阳花米兰)","size":"40*60cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H003811.webp"},{"sku":"H004278","name":"Hydrangea & Peony Flower Row with Leaves","size":"40*60cm","mat":"PE / Latex","occ":["Events & Arch","Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H004278.webp"},{"sku":"H004287","name":"Fern, Rose & Dahlia Flower Row","size":"40*60cm","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004287.webp"},{"sku":"H005848","name":"40x60cm Willow Leaf Flower Row","size":"40*60","mat":"PE / Latex","occ":["Events & Arch","Wedding","Hotel Commercial"],"img":"https://img.leofaux.com/products/H005848.webp"},{"sku":"H001792","name":"Hydrangea Flower Row","size":"1*3m","mat":"PE / Latex","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H001792.webp"},{"sku":"H003812","name":"Maple","size":"40*60cm","mat":"PE / Latex","occ":["Home Décor","Autumn Harvest","Wedding"],"img":"https://img.leofaux.com/products/H003812.webp"}],"trees":[{"sku":"H005925","name":"Mushroom Half-Sphere 5-Head","size":"60*35*120","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/showroom-trees/H005925.webp"},{"sku":"H005926","name":"Mushroom Half-Sphere 4-Head","size":"48*40*120","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/showroom-trees/H005926.webp"},{"sku":"H005928","name":"Full Sphere 4-Head","size":"55*40*150","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/showroom-trees/H005928.webp"},{"sku":"H005930","name":"Spiral Tree 90","size":"25*25*90","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H005930.webp"},{"sku":"H005932","name":"Three-Tube Three-Sphere 120","size":"45*33*120","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/showroom-trees/H005932.webp"},{"sku":"H006201","name":"85cm three-pronged palm tree","size":"55*30*85cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006201.webp"},{"sku":"H006203","name":"85cm Three-pronged Red Heart Taro Leaf Tree","size":"55*30*85cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006203.webp"},{"sku":"H006205","name":"110cm three-pronged tortoise shell tree","size":"60*40*110cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006205.webp"},{"sku":"H006207","name":"110cm traveler's palm tree","size":"60*40*110cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006207.webp"},{"sku":"H006209","name":"125cm Three-pronged Red Heart Taro Leaf Tree","size":"60*40*125cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006209.webp"},{"sku":"H006211","name":"125cm traveler's palm tree","size":"60*40*125cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006211.webp"},{"sku":"H006213","name":"150cm traveler's palm tree","size":"70*70*150cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006213.webp"},{"sku":"H006215","name":"Artificial Potted Foliage Plant (H006215)","size":"70*70*150cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006215.webp"},{"sku":"H006216","name":"195cm Areca palm tree","size":"70*35*195cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006216.webp"},{"sku":"H006218","name":"195cm traveler banana","size":"70*35*195cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006218.webp"},{"sku":"H006220","name":"190cm Areca palm","size":"50*50*190cm","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006220.webp"},{"sku":"H006222","name":"Artificial Potted Foliage Plant (H006222)","size":"70*70*95CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006222.webp"},{"sku":"H006224","name":"95cm Areca palm","size":"70*70*95CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006224.webp"},{"sku":"H006226","name":"90cm Eucalyptus","size":"50*50*90CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006226.webp"},{"sku":"H006228","name":"Artificial Potted Foliage Plant (H006228)","size":"50*50*95CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006228.webp"},{"sku":"H006230","name":"Artificial Potted Foliage Plant (H006230)","size":"50*50*95CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006230.webp"},{"sku":"H006232","name":"Artificial Potted Foliage Plant (H006232)","size":"50*50*95CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006232.webp"},{"sku":"H006234","name":"80cm White and Green Schefflera","size":"40*40*80CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006234.webp"},{"sku":"H006236","name":"80cm reticulate leaves","size":"40*40*80CM","mat":"Silk Fabric","occ":["Home Décor","Hotel Commercial"],"img":"https://img.leofaux.com/showroom-trees/H006236.webp"}],"vines":[{"sku":"H002678","name":"Dense Cherry Blossom Garland","size":"180cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H002678.webp"},{"sku":"H004474","name":"Apple Blossom Garland","size":"200cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004474.webp"},{"sku":"H004520","name":"Large Tea Rose Vine","size":"170cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H004520.webp"},{"sku":"H005010","name":"Artificial Garland (藤条)","size":"180cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H005010.webp"},{"sku":"H005673","name":"Small Sunflower Garland","size":"230cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H005673.webp"},{"sku":"H006105","name":"Artificial Leaves (橡叶松果圈)","size":"55cm","mat":"PE / Latex","occ":["Home Décor","Christmas Winter","Autumn Harvest"],"img":"https://img.leofaux.com/products/H006105.webp"},{"sku":"H006110","name":"Bamboo Leaves","size":"60cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest"],"img":"https://img.leofaux.com/products/H006110.webp"},{"sku":"H006116","name":"Artificial Flower (松果珠串圈)","size":"60cm","mat":"Silk Fabric","occ":["Home Décor","Christmas Winter","Autumn Harvest"],"img":"https://img.leofaux.com/products/H006116.webp"},{"sku":"H006123","name":"Rose Leaves","size":"45cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H006123.webp"},{"sku":"H006135","name":"Real Touch Peony Leaves","size":"50cm","mat":"Real-Touch PU","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H006135.webp"},{"sku":"H006144","name":"Hydrangea","size":"43*58","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H006144.webp"},{"sku":"H006159","name":"Camellia","size":"60cm","mat":"Silk Fabric","occ":["Home Décor","Spring Summer"],"img":"https://img.leofaux.com/products/H006159.webp"},{"sku":"H006164","name":"Artificial Flower (陆莲小花组合圈)","size":"60cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H006164.webp"},{"sku":"H006178","name":"Daisy Garland","size":"230cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H006178.webp"},{"sku":"H006191","name":"26-Head Sunflower","size":"250cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H006191.webp"},{"sku":"H007373","name":"Lilac Garland","size":"200cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H007373.webp"},{"sku":"H006121","name":"Peony","size":"50cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H006121.webp"},{"sku":"H006130","name":"Rose","size":"50cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Wedding"],"img":"https://img.leofaux.com/products/H006130.webp"},{"sku":"H006141","name":"Rose","size":"42*75","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H006141.webp"},{"sku":"H006153","name":"Rose","size":"64cm","mat":"Silk Fabric","occ":["Home Décor","Wedding"],"img":"https://img.leofaux.com/products/H006153.webp"},{"sku":"H006158","name":"Rose","size":"63cm","mat":"Silk Fabric","occ":["Home Décor"],"img":"https://img.leofaux.com/products/H006158.webp"},{"sku":"H001268","name":"Sunflower Vine","size":"180cm","mat":"Silk Fabric","occ":["Home Décor","Autumn Harvest","Wedding"],"img":"https://img.leofaux.com/products/H001268.webp"},{"sku":"H002887","name":"Large Sunflower Garland","size":"200cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H002887.webp"},{"sku":"H003270","name":"Artificial Flower (一米杨兰串)","size":"100cm","mat":"Silk Fabric","occ":["Home Décor","Wedding","Events & Arch"],"img":"https://img.leofaux.com/products/H003270.webp"}]};

let STATIC_CATS = {};
let STATIC_TH_NAMES = {};
let STATIC_TAGS = {};
let STATIC_MOQ = {};
try {
  STATIC_CATS = require('../assets/product-categories.json');
} catch {
  STATIC_CATS = {};
}
try {
  STATIC_MOQ = require('../assets/product-moq.json');
} catch {
  STATIC_MOQ = {};
}
try {
  STATIC_TH_NAMES = require('../assets/product-names-th.json');
} catch {
  STATIC_TH_NAMES = {};
}
try {
  STATIC_TAGS = require('../assets/product-tags.json');
} catch {
  STATIC_TAGS = {};
}

const CAT_KEYWORDS = {
  all: [],
  single: ['单支', 'single', 'stem', 'rose', '玫瑰', '牡丹', '绣球', '百合', '郁金香', '向日葵'],
  bouquets: ['把', '束', 'bouquet', 'bunch', '花头'],
  greenery: ['叶', '草', '尤加利', '绿', '芦苇', '枯枝', 'leaf', 'leaves', 'eucalyptus', 'grass'],
  walls: ['墙', 'wall', 'backdrop', '花排'],
  trees: ['树', 'tree', '竹', '芭蕉', '蕨'],
  vines: ['藤', '条', '花环', '花圈', 'vine', 'garland', 'wreath', 'wisteria', '紫藤'],
  orchids: ['蝴蝶兰', '兰花', '泰国兰', '蕙兰', 'phalaenopsis', 'orchid'],
  fruits: ['果枝', '红果', '浆果', '柠檬', '石榴', '柿子', '苹果果', 'fruit', 'berry', 'lemon', 'pomegranate'],
  potted: ['盆栽', '盆景', '带盆', '小盆', 'potted', 'bonsai'],
};

const VALID_CATEGORIES = new Set(Object.keys(CAT_KEYWORDS));
const CACHE_TTL_MS = 60 * 1000;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 48;

let catalogCache = {
  loadedAt: 0,
  products: [],
  categoryCounts: { all: 0 },
};

async function loadLiveCategories() {
  let merged = { ...STATIC_CATS };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const bust = Math.floor(Date.now() / 60000);
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/public/quote-product-images/public-categories.json?t=${bust}`,
      { signal: controller.signal, cache: 'no-store' }
    );
    clearTimeout(timer);
    if (res.ok) {
      const live = await res.json();
      if (live && typeof live === 'object') {
        merged = { ...merged, ...live };
      }
    }
  } catch {
    // Graceful fallback to static categories
  }
  return merged;
}

async function fetchAllProductsServerSide() {
  const now = Date.now();
  if (catalogCache.products.length > 0 && now - catalogCache.loadedAt < CACHE_TTL_MS) {
    return catalogCache;
  }

  if (!getServiceKey()) {
    throw new Error('SUPABASE_SECRET_KEY is not configured in Vercel Environment Variables.');
  }

  const visionCats = await loadLiveCategories();
  const allRows = [];
  const batchSize = 1000;
  let offset = 0;

  while (true) {
    const query = `products?select=id,sku,img,name_zh,name_en,name_es,name_ar,desc&order=id.asc&limit=${batchSize}&offset=${offset}`;
    const r = await supabaseRest(query, { useServiceRole: true });
    if (!r.ok) {
      throw new Error(`Supabase products query failed (${r.status})`);
    }
    const rows = Array.isArray(r.data) ? r.data : [];
    if (rows.length === 0) break;
    allRows.push(...rows);
    if (rows.length < batchSize) break;
    offset += batchSize;
  }

  const categoryCounts = { all: allRows.length };
  const normalized = allRows.map((p) => {
    const upperSku = String(p.sku || '').toUpperCase();
    const cats = Array.isArray(visionCats[upperSku]) ? visionCats[upperSku] : [];
    cats.forEach((c) => {
      categoryCounts[c] = (categoryCounts[c] || 0) + 1;
    });

    const nameTh = STATIC_TH_NAMES[upperSku] || '';
    const tagInfo = STATIC_TAGS[upperSku] || null;
    const tagColors = tagInfo && Array.isArray(tagInfo.c) ? tagInfo.c : [];
    const tagOccasions = tagInfo && Array.isArray(tagInfo.o) ? tagInfo.o : [];
    const tagMaterials = tagInfo && Array.isArray(tagInfo.m) ? tagInfo.m : [];
    const tagFlower = tagInfo && tagInfo.f ? String(tagInfo.f).replace(/_/g, ' ') : '';
    const tagSearchText = [
      tagFlower,
      ...tagColors.map((x) => x.replace(/_/g, ' ')),
      ...tagOccasions.map((x) => x.replace(/_/g, ' ')),
      ...tagMaterials.map((x) => x.replace(/_/g, ' ')),
    ].join(' ');
    const searchBlob = `${p.sku || ''} ${p.name_zh || ''} ${p.name_en || ''} ${p.name_es || ''} ${p.name_ar || ''} ${nameTh} ${tagSearchText}`.toLowerCase();

    return {
      item: {
        id: p.id,
        sku: p.sku || '',
        img: p.img || '',
        name_zh: p.name_zh || '',
        name_en: p.name_en || '',
        name_es: p.name_es || '',
        name_ar: p.name_ar || '',
        name_th: nameTh,
        size: p.desc || '',
        moq: STATIC_MOQ[upperSku] || 0,
        cats,
      },
      tagColors,
      tagOccasions,
      tagMaterials,
      searchBlob,
      fallbackCatBlob: `${p.name_zh || ''} ${p.name_en || ''}`.toLowerCase(),
    };
  });

  catalogCache = {
    loadedAt: now,
    products: normalized,
    categoryCounts,
  };
  return catalogCache;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Vary', 'Cookie');

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  // 第一步：严格校验服务端签名的 HttpOnly 注册凭证，未通过直接返回 401，不查数据
  const auth = verifyCatalogRequest(req);
  if (!auth.valid) {
    return res.status(401).json({
      ok: false,
      error: 'Registration required to access the product catalog.',
    });
  }

  // 第二步：校验当前 IP 与该注册账号是否已被管理员封禁，命中则立即吊销 Cookie
  const clientIp = extractClientIp(req);
  const blockCheck = await isRequestBlocked({
    ip: clientIp,
    email: auth.payload.email || '',
    leadId: auth.payload.lid || '',
  });
  if (blockCheck.blocked) {
    clearCatalogCookie(res, req);
    return res.status(403).json({
      ok: false,
      error: 'Access denied.',
    });
  }

  if (req.query && String(req.query.mode || '').toLowerCase() === 'showroom') {
    return res.status(200).json({
      ok: true,
      data: SHOWROOM_DATA,
      user: {
        name: auth.payload.name || '',
        email: auth.payload.email || '',
      },
    });
  }

  try {
    const cache = await fetchAllProductsServerSide();

    const rawCat = String((req.query && req.query.category) || 'all').trim().toLowerCase();
    const category = VALID_CATEGORIES.has(rawCat) ? rawCat : 'all';

    const rawColor = String((req.query && req.query.color) || 'all').trim().toLowerCase().slice(0, 32);
    const rawOccasion = String((req.query && req.query.occasion) || 'all').trim().toLowerCase().slice(0, 32);
    const rawMaterial = String((req.query && req.query.material) || 'all').trim().toLowerCase().slice(0, 32);

    const rawQ = String((req.query && req.query.q) || '').trim().toLowerCase().slice(0, 120);
    const keywords = rawQ ? rawQ.split(/\s+/).filter(Boolean) : [];

    const page = Math.max(parseInt(req.query && req.query.page, 10) || 1, 1);
    const requestedLimit = parseInt(req.query && req.query.limit, 10) || DEFAULT_LIMIT;
    const limit = Math.min(Math.max(requestedLimit, 1), MAX_LIMIT);

    const matched = cache.products.filter((entry) => {
      if (category !== 'all') {
        if (entry.item.cats.length > 0) {
          if (!entry.item.cats.includes(category)) return false;
        } else {
          const catKws = CAT_KEYWORDS[category] || [];
          if (catKws.length > 0 && !catKws.some((ck) => entry.fallbackCatBlob.includes(ck))) {
            return false;
          }
        }
      }
      if (rawColor !== 'all' && !entry.tagColors.includes(rawColor)) return false;
      if (rawOccasion !== 'all' && !entry.tagOccasions.includes(rawOccasion)) return false;
      if (rawMaterial !== 'all' && !entry.tagMaterials.includes(rawMaterial)) return false;
      if (keywords.length > 0) {
        if (!keywords.every((kw) => entry.searchBlob.includes(kw))) return false;
      }
      return true;
    });

    const total = matched.length;
    const start = (page - 1) * limit;
    const items = matched.slice(start, start + limit).map((e) => e.item);

    return res.status(200).json({
      ok: true,
      page,
      limit,
      total,
      total_all: cache.products.length,
      has_more: start + items.length < total,
      category,
      category_counts: cache.categoryCounts,
      items,
      user: {
        name: auth.payload.name || '',
        email: auth.payload.email || '',
      },
    });
  } catch (err) {
    console.error('products api error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to load catalog.' });
  }
};

module.exports.fetchAllProductsServerSide = fetchAllProductsServerSide;
