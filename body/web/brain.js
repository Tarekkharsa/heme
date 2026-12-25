// A small language model on this device, for a browser that stands alone: what the tables don't understand it reads,
// and it answers a plain question (docs/DESIGN.md, "A model in the page"). The model is Gemma 4 E2B (Apache-2.0) and
// the engine llama.cpp built for the web (wllama, MIT), on the graphics card through WebGPU; the page offers it only
// where there is one. Runs as a module worker.
// Nothing is fetched before the person said yes on the device (the kernel asks, and only then sends `get`); every piece
// is checked by its SHA-256 and kept on the device; nothing that is said or written leaves it.
//
// Jobs: `get` fetches what is missing and answers `ready`, or `part N` while N per cent are here; `how` answers the
// same without beginning anything; `drop` takes everything away again; `ask` and a question answers the model's reply.
// The kernel names the form of the answer on the question's first line, the model can write nothing outside that
// form (a grammar), and the kernel reads the answer as it reads any model's.

const ENGINE = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/', HF = 'https://huggingface.co/'
/// Files come in pieces of this size, so a break costs one piece and a wrong piece is thrown away alone.
export const PIECE = 16 << 20
/// What is fetched, from where, and what each piece must be. `tools/brain_get.mjs --pin` writes this table.
/*FILES*/
export const FILES = {
  engine: [
    { name: 'wllama.js', url: ENGINE + 'index.min.js', size: 117737, pieces: '2ecbe275d43cfcfb853d431dc4a988bfb39252410b4d647f51db867aa7d117c7'.split(' ') },
    { name: 'wllama.wasm', url: ENGINE + 'wasm/wllama.wasm', size: 10126184, pieces: '4479bbad00e1d88b434c846313ceac3e47b4fb96107e691546e78ea3d99f62f5'.split(' ') },
  ],
  model: [
    { name: 'model.gguf', url: HF + 'google/gemma-4-E2B-it-qat-q4_0-gguf/resolve/675cff42a74c774d6cb76f76d8eacb49b48c9b93/gemma-4-E2B_q4_0-it.gguf', size: 3349516256, pieces: '56d1296924257597c6ff79f3200b39f2f187e01078807a14776446c53869f246 cc72a8b70db0d02a6cdc86d053d1a0a94437cbdef35edcc2260b99c7c078a1fb a5bdfc2af3d183ab62547163c5e6cdc810fa8b73ab80535a0333a2d37b3fe18a fc4ed3caa40beb5a9b00d50f35b71c0c5f9d160005cce793e5f7d96929eca021 4fd9bf25bb58f41a4088dea778c431decec8136c643359a1442d292f2097f05b b5fbfc9025d73f1a53e685c09e22c5c6a72a48ae594fdd21a37d604352408649 386f1ffbce64c2fa16858f3ea0a41cb52af10e1e406bb475236b958ddc39e4f5 0cf1c30dfc0797f7cdd265496ff2dab47a0ab0a3b6de6bd9abb6e8d83cd13711 7e673b9c00d685ff44b6656b2acda1fc01c2099ef29c65d63c1707ac6992423e f61ac5a5c6a2e481cf9e465ed96abf8c04cc9bd99cc6c3c35698b9b33cfc2f9a 5d7fc625ee8a9b1639e12cd23f040fc631a863783122d0e743a60c2cf40c7516 cf097ebff45a44fd09aa8e4fd3523bb5aa26bdde0941f4ffdce29ce25a20702e bb3ce55cce95f8f48931b3cadd6787a4ded057efe80d39e8cf49e0d11ffd6a3e 687fde85e95d6de4cde4589af34c7e7aa3378cf27cbf4b0c8bcd6981d9086a40 201e169525de69fdd736f2006a1dde38b39bb133229624fae9bcb53b905bee47 729614764cb41311c5670e4d73470820b93f4cb0120440bc63f09496f035240a 0c685153b0027c367f6e7fe109413a384de8aa6f6e8c3be11b3d72a1429acb77 1f514c387a63c458b890d4d6048c150b458ecd6cce5319e0b860d9cf020ec387 a542861991f1f4196a2638fdc614f3190ad9464ab208fade5e2ee344462cabc9 eb52faf9116ce23af3f03cfbd35b2aac705cfc07f8cae86d70bfd91fb474aac8 4970f5d510f1ccb422cc90a17edec7496673ca4208fa7a7ffd999945099b4927 0af294e1601e20d54d5559c4509a9e3092887dec86d8efbc9ad5ebdee6e8ed40 64a69d2d87a1be2f4c0e4e7c7b3c4293cf9cd72a220aa94ec62dce48a33891e2 70222e336dd070be80f37019b37a3618761a5c7c6ed47848d96417c486365116 d71948ef2003e518b3bef617d9ae40afde8e8cd8b4fff7b65d1582948c79976a 0b916948a54e06f110252256953b43f19c87f0c147871a98d6a1ac51d48c0a9f 221ca89c3cfa046f534c9c80922ee077ec4fed0478897a64394a55280eb87817 e41db5c37f22f0e56b61bc81e2925ea060dd9937543bb1063ab61a56f0ccbdf8 862e197a85b6368e723847e543ee6b89e73a4ffabab8e1fe5be928d38cfecb26 f375b0816d8649c8dade744c8b0385e92e8927e8a6178cc2cb4042934d3e41a0 cb126b3b601857cffdb05d32877bdacfcf6cac7cdc59c816469c1caf7bc0914a 36986a1eed7e84fe33a0dd06ef0f4d97286861fab25120b6ba67edb3748e9bfa ffbc0d7c2d4b07467a767da1ca79e9a9060f478980b6d1fa1951285c4b45ee46 e7939a669a4954e170f0d4672816272e951266a3af54ba3c007dde47c9ea4f8c 1f3d8d664684f679c338f4fc14dd390bdc261c426d1ff7842cfb8910a8114684 18b2ce71f22f3403f43e4b859264669d88a498f7692e1d8761127f19c45e0219 246b589b4bf2c0fb0d5710ca84e2dec1c42a7554707c643489c3da7fcca004bf 2657b913f39f2f3727fb278ada266b95c851fe672b2eb56ac5fcefa13b6068ef a34cdd24ac08fd1d59301bd537b37f6d74f4dfa77b084c4ac0c3347b8704a2cd b5a3ab40810cc9453928358dcae40e80b45e5e3c73eafbed3e1e06b199e3862d 56c69745c95ddb32b2a43264d8545ad3bbb61add472182e5cfb3179d1a3f03d9 db58230a544818877476896acc6af8c95ddd82b9d0507267d70d80c0f586e8f2 ddee8ae80285f2ddaa5f6095a43120e0158e4da2e98214e13365476b51bc4de9 7852732835a37a79c6f4c4b2a36c82258535b87a1d6e31b1087a92831a8c763b 53cf1123e9612aa65b52f185c1496f7e77dc10f5f43f81c02fdb0d1f3a91f7f2 ba4f433082418dc717d51aa0456f2e43ccc1d2a8397842571992fec01b4890cf d5bfac2983d305441eef2d9cbb68228351a4608679ffa73801b109de150dc3d8 0a4e4796308028cb9713faa1000c9d986893fa7bc522bdce2a288df3e758d05c c2f01a74ab3966743578e1ddc0cf5b7b818535c7e4705f087deb3216fe73e74e 49d8a17d7359b31b04d64f50efd08b9b54d7e7da8f256f4a7cd152f087929ef0 f47b910335c792311346a522f297593cc97f3f3ce01a431de569ddb2c868053f 3d80fdb563ac3ac0894ddc60d751c4141c9d1e4d5b79e7b700193ff028e114ab 492cc0f4c64fe08e07727906943487f1b58c2a53c554a2e7fe2147d20a9d6d11 635afc83a080b1702ebbee75f37d60842d88f1fd93dbf36882c607eda78db214 86b83bde08ed8366c190286bb857697165c8d71f9d42ca7df51186636937d154 7d9fc6145459fe2079b31104e585c23db3a052c7554a49757220e4da8d0f420b a87a68a69401cce6a86fa403c4d2179a16b2ab539d60f8852d6c955d57e8728c 7cdd43e0c021fd6461c64903408798ee16eea537133eaaf9f06d4c45a99449f5 cebdb53dc0ffc67c16ae90b1b46285e38aa3d2a1b72e3332a8322ede4103ccb5 ecd5aefb5ac7115570a49a433b2d0f1201c857c64fceb13d3882cadf9059a544 b92ee6b99c9805be813446eb9d50a949e545fa811cc0d23d59fdd3038f74e42c 1479270081574b743f8bedd5fcd45e2c581506b4893bd6ab6db6c396acf382cb 2e9ab8f60154438d24236c48fb3d6f39decbf784165d90a9b4f22e8e20b36f8b 048d627f4e0bf9f096dcad6f2f1e29eb9de7c852d75fbd24ecf2a4097afa0744 97f908d848f1882adebfea7d3cb49f00d8bcd3343ec3afee4d0675143f6d7689 3ebb320af1fc7b3d96ef62b61966ab9cd66c76a6b4a9d3fe09883c28870dcbb8 541ea7f01e4b4feb90036e7e6641f1a3155f19f03ecebc2976d199a345d5588f 4eb6257c4fef35f54a0ca2c34de823b3ded048430a3a376ddbf3300d5d9b036f 40e275757f57fde38dfd961103bd129eb55db0f528dab6e03007714843222a39 eab2b5c3faf416b833750fe994f1e00aff548d3a2da68d5539266076f25492c9 1c183c1ce378f1d8dcbfcd5991a0d5734817f128f36d65a2da53d072909bf331 5d501699eb3c62edd92a7986e8337b56f6a81a257d2c2ecfec9003a3a88bbed1 cf041ce292fb9e91d59436a5b30e45b006dbc580da5edf482d588f8ae36b03c5 1d00a92f496e33878d4314dd38b61e8a09d4e2e77d77e449f918fd9fabd6caf4 0550600f9ed4b0cd6c52933810d05aecf284ea7215198b20d277ca946321a8a5 ad47ee898b7e5a7834a5dbdf3be5280b1b259c5805f1879a894e288d437f52f5 eaeb09220cb56864dd547563750de2aa6728180caf5df6752232a453430c4bc5 813467521f8aa06b5e4144fbd5b09956a48bda580b5811de9a7eb8757d02db77 5bd3db887a1e8eb6f610bb82cf21c198fba5167586b908ad526d8c4c8ed0069e 0f4efe81bbad88d6d01f0f3f12293bbcb2ef88b8213878e95d6cc5a5c478330c ae8fc5dae4cbf63508245792e977fa5e7ba0d29e13bf0db9ee987b61c7eb337a 24e88c8cf656f72a9356651d21ec1da0b73fe9301a2c314ced73a90fdcb3f405 7355e69828de94da84eaaf12d66a821d29c73da87731713960434404f549fde5 be2e238cd25a82f0ab2ae5acdfdc6bcfe5441d123f8262fd4045f8119c041956 ae0ec08fbfe5cc5135aaaaafffda7d5a87ab8c4ff5545b5138e6df5fba30704b 164f6c89fbdde57c4917e220f147a22c0a79aedf47287de57b062eef29929d88 e5b988c45f47b97911552576e9e5d061dd71288a89368c05325ef5de31c53fad 5d032f853cdb37a92257e3d2e3f4d36a50c78d85c03618e86cb40d7003126be4 3447d39ebf5bb657d1c239102248b648a25da0e4b92039c390cebf522b38f24c 1ed2fe01685409c79d75b1091488fb4f5b689039de031768475903ef19137dbf 24295f15603cc9e3f7698953c5a725557b6aae6eac73582acc2ee488d7fe84a1 1e08fc73d32d9fd701f747861c63dfde451ce02a7cd579fc106bef93aef73f88 db53b32d7a69fb8fdabb6904262bea09e4784b85fce9aceabb99a8c484aa1012 4595286d1716e497de15b4cc2a10d3ba4e92b0cb6345b50d08cde18ca497bc53 809d3e9f696cef63efec290ae90e237c7167a8972154e79c86c4dc3fc8bcb5a7 19aa1cdaea5e17d7c4faadde9af6da209a282df022d1df4f7d35e14085d64982 908faf8bfcd1be960d467d20d4de8bb3002d6187617f942b43fcbec2eebf764a 4792ae5c3ba7566ef1ed7e24dd363b1b16d9cb4bda6fa108763ef0fd3c25a032 0791e90ac4302cbfdb942a079dc99f11b9eb4e4485441029d2e5014448ab5dcd ad06e5150aa9970a0479bf753f5f2c0016ccea9203d7b863de91241e14c92cc1 2cd0a780e6825bf1281c8bd15ffc7e6922ba3eaa9e2538a71fe4af7a6630d0ff 2430f693773846e14e87df59c9617d480fe102563da6dd643a361acd15edcdb1 4036c43b93bb88d3e495ae12ea660325623f66d98ab187b05e2d9a45aa57752d ed77121ae1aa4eaa152c494a19c421e3732b3155f413cf90f0114fc66845bacf cba9ecacee50c86f3a923c24a9ec8c14576cfcc7a69f1224f315b26869b4a0e7 7e3beb66ba6e13062d1345f0d1740047aea8735d25ebb6647e6af6e538bac223 fb74984dc7ea2444e818fd384809ec978168664474275caf79f6442247b135d3 4bf2cd9c9ef187430c0fc1ed990fd22a72418a3f5344b24052b1f18e9c7f85f2 bcf174f56b87718690440ab0f1896e45ec0778cd6c56f4b8a39797479faac009 b9db8d67dcb4a74089d4bca05819d43907642507ede0a2f05ad1730783a184a6 42b6fc9e4e4f542a131f5e8b691b14dd15d9bda98e7f6c7217e2a14150b0c6ab 27e883eed20b290240e6508ca77929a394eedc0bfeaf7b445c603322ab97ffdf 85890010f518d48db7bbde4602a5a3f8a4b47903bd5acdb0ce6e4ae316aaf790 e08cf3043ea6282d88629cf9b7a5e170a84e5731ce9e7417dfe79ee616909717 0ce57f32dd61204694471836e4007e2df4ce039ae2fddf03be3a871d30266c8b 9309727a01a6c8af9acf99f8128ef774c1afbc1af8b3f256344616163265bb0c 2ceb9197a3b7f110c2221a3d849322cfc0cbabc32aeb5015c9452d1a0cef1a40 1c3ab97cd1d367aee2b8f89d46180b569f73c04a37f359d7612331fd9db8039f 031542dff5245d816c8436ecb10fc0c43524326c5cb06f1508a8d010bc3b9da6 6b6514c7f7420181ad3f0538a52aa71c18b6f7a9f074c7481c2fd0a23dec3fc5 7faa7a3c36631f018d5811feb9189c92f586ec54c453faa38205c3bb5bab2ffd 9b9080b2895daa02e03b06ff038febcffffcc603a4ca290b01d47eb3592cca5a 6abb465a7262cf300e6218302655994249006d66ae7829076a01c51e3ccaa227 5a9ab7884b59e496c2d575aeb42f6fde0bb0b7243951f29494e135edaff0e381 a51394a6de7ce16589ad0bcbab5cf37100a67deb0241dc16a0312f51403e79cb 4913a626296615d25af6574f3b28daf03413c9bf659954d7ca12ff247bb0040e 3472fee7a70c5b3169f15d3e6b588be0750538a3097fb8ebe7d4109c4bea057d 104eb61e02908fcded4cac9cd460b75dbf136eb9d6c57f02fe2e77f28197a870 763bb67a509b5eeb364667ff1aaf1cc3bef1f506890b0556c31cef3264cc61c7 766e696efa21ddc529849f2fd16571e9e77c11ab9d4d481386fdacefc95a10b6 8c6ad441190f549d6396c0f61fd5e0f9d6f17ffc60736a6ac43787bddc41fbf5 a533723e874e905908d2aa7177aa023cb92b17fb7231527d336d3623080c4d04 2afcef983e4d0ab9fb346578f05f281dd3b1f3ea053640d9b9cbf52a8985c846 00d22642d5b0998f554d5e427db84729d370469841b67953e1546b53412b22fa 7a436d31151372893fada2fd02b1f90b419c688defd08b531deefbc89f760264 535d26a893994b0cbabd90ec80884226e22d77d37c988263de8cbb6e87830025 4e75bf16a5279bf4d3fb2b2df995351204e8efa9b2d7149052ccc25d492b7312 c09fed4e92f45cb3da766325e2e8e1d2d7b98957abb2c0fe291be886e30fc621 6b87f71033edd29dba023e9de9f26a5b87122535ed56f8d97b5328dfe9a87ced 661187da67b566a1fe9a96afd716b774732a24d0103e6529860bdbfe58c9ab6c 223bc3c5baa6a9bfe8979a30cb59040bdd88914ec546ba8ff66612f1d0ab16d6 edbc7b84487293cb72593ffc57608697bb875801d64fab93a80b3c5721ecfa7a 99cef35497cc4b59088b819de94755b0022439fb28489061baf80d57ecf5c088 319c2b0f6afebe4530cb1a7427b9e1e9c63a83023a40b2a3fc002978a7bed949 b58e0eb06511616885b9af3cda870b1241bef1ab4ebe418bc934df1c3fcef029 dcb5c2a2c6e0e1a1eecd1e8cbb9fe67572026c64cb06b43d9e7784a88000fbcd df440352de23b6f5a78cc554d1ef5e9306f1a9d6f55bc4a7779b3d6a93d5064a c8ebdb54013a9e8345c368f69f65af5e86c58764f725e6535b1f2275817bbb53 ed18221fced9fbcbc38ddac1cba39e14bdc7a6a07a29debd01859fa5fd44a238 b52086a0172ba5c4514693788fedec433f340a8ec660c953bf8268cae7039816 36cec1f7e57760eaa48da4ea1ae2d46a9b25914fcb1d1ca146a31472e5d95b72 0fcc15c07cbf88633000bda2b13494e34fab35db3ac89355f201655fb19c8198 70b0a55b86b3234d7bc67284b7f993d882f02231e55338c3fd6818ddaa7e0ced 64a9a0fa102a6871c9aec3cc01237a4c4bc73ea1d84cf2bb68f687f9a3ebff4a f78d6937aa5cc8a6f537c3899b2f8d552eb5a809fc6f81d81e72f20e3805dbd1 1c7a5072790b2d1046de1c8929f4b42faf1ae72075c9322316113d9628c9b8a3 f2112c43119f7eb70713ef2ccf87c4f73c35201af9e818067c79b96a63cfc45c be444f9973f72c3b09a80317f1178d2ce30157472748fbc8e0ff816ffa3d4f66 6eb79e966b9623a741a629f7c305951b07c44e0cc2665cb97e4832e18b8d3f3a 19c072be2a3a6c997769f6de39e4948310ff1420f10fb84dcf4126cbb3afce40 ed207eba80d205a1e2957d5872d2ab4ae99a2fb01eba77c6783b65f2f834977b dced606e195dde9c556a3201fc76fa04e935e3642c8d54074935d6cf2e135254 01b40d8c36fc1f02cd5d448b2236990171e0e4a784e68359393965e531920814 3cde9a4d66b434c5d32f4049f7a92f2f91dcd622fa7f122ddec0d12037a17ce4 357af5d8bfe801d0db5288e0a02f4d4be0209557a67c992f768faa9ae88b29ac 5bd50d6e646b64ac37ea06542d30c87f71fb9885c7e6ee9084dec4116f985b1e 8075dc8e13a79e02e7152ae8451724689b31557275020fd0b7bff3d7c712d9f0 81e7e8624eec683c3b07f07c42e8a9063866ecdb8215d449ab4fe1324ed50a38 96f24e3e4d69389f8a194ec58f0869ffd006da72d414def53b9fd43f48ab3e7a ae06eb03526a18c9dcd4b62a9541fe2c57ede7a68f6910925485deaaf537b953 4190411a3c679c5a13012ca061c1bb566f269fea279555ce51499b1c278c4423 ecd6f124820ef6446d90725dcf6da3cd1d9754c2aa77637895039f980f2ca2ce 8ebfe0896c30bf53763fbef991c950047249b1bd3b0da1b25511d18cd22bda61 9385aef88f6a551247d817f3f58a1d25f68e17a0b0edafd7cfd5f8f14a647534 04c94c200eb68f29ea9c91ddd1319a36e1892aa4c86f81278e15b281ee55c31e c091ac92757417e35b1713367c3cab1d978ce3608023c66b66cccdf844e6a1a4 fd414ca0542c6f9e6bda00fef21649f9a2a0447f5aaa23d7c6b68570e110a824 c32cdfdd60fdcac011b095b371db584d4eda146d2c21c99cebeec5d01514d441 52a4d49695188cf240cebe18fb4134b4d2e42dc84e85458074777bac3fd5a31f fb3f574ac8df462767bb26035c1f4274fbaead1ac946fd30730d525d52bace52 bc321a7808c60459e49bbb6993899266d409fbf5cc689cf447065f55860a96f6 78fe33719e7ce118523148b8b65ab1b3e4b43d8569aa6d01bee0a9b77717efca 5903e948c0797d708dbb2cdcb1989f3e98d117ba923efdbdaa13a59a328573b4 315fc774c849853da46b390700b00e3a281daac22440d06705bb7d20d90e4f50 d486f1233c41a9760f1cea662bbbb90586c977df193d8b2315d50b93c2fec2ab d859ea1578fe76ea85577a44da812679ec6c8a6e78a21a993edbffe37060d9c6 ecebdbc5f722ec2fa50fb939fbaeb48b7a084a0331965687959d22c16d4fa7b9 61f640f4c81e8f32520887c6376798e4de5c0b531c7e17965bd1f4d4651876c2 8b83888fe87e5a6f0a217a97ce2391baa345c391c050e5349c3e7032ae57ca80 14233a4532d30478577f21f94d417e330770f49e761966989a2a961764c6fbc9 1f2b7dd063647b893023fe8791e8d9bfc945a9d9dc4e1c59199231d2bb938871 258c85bef0a0e30007e8071c6c21684f603f2e1e064fbd0a5d345503e288beb8 ab5ce5fccf27ac35ef44cfc54099b697db881e473229b6fd3c344a464e6c0ac5 cc26dbd2e03ac1fb9da21d9a4f423a261191af4080eae6e7162643b05eef4868 2d2c9c30c83c9c0bcf26e8280d8a87b1ac86ec809551197f4a21aa5d00c849f4 a7aef8a5412ab3785c39be17b99de3bd0e398611dc3a47aa1dc35bae205be02c 36e2136f18d34d17a2d8de1e5c690803f907b3ca74fa461e388e11b8288d2e84 c27590e1ff779fdaa3a4798fdc0bed34698bd95e621185ea7d1b8c3f4055f5c6 ec94ce09b3b71b425f4a8f7739ef96913f4b716645814b5917fb5e917e6e660c cec03b3cb5757704094e61e5acdcc5c344ab5a7704921efd8fe069388dada562'.split(' ') },
  ],
}
/*END*/
/// All that is fetched, in megabytes, for the tools.
export const megabytes = () => Math.round([...FILES.engine, ...FILES.model].reduce((n, f) => n + f.size, 0) / 1e6)

// How an answer may look, by the form the kernel names: one line that says, makes or does, which is what the
// kernel's own reader takes (core/understand.blood). So a small model can't lose itself in chatter.
export const FORMS = {
  meant: { most: 200, grammar: 'root ::= ("SAY" | "MAKE" | "DO") " " text\ntext ::= [^ \\n\\r] [^\\n\\r]*\n' },
}
/// The longest question a small model is asked, in bytes. A longer one wants a widget written, which it can't.
export const LONGEST = 16_000
/// Heme looks for "larger AI", and then says by itself what it can do instead.
export const TOO_MUCH = 'FAIL This needs a larger AI than the one in this browser.'
/// The address the engine asks its wasm from. It names no server: the bytes come from the device (see `load`).
const WASM = 'https://brain.invalid/wllama.wasm'
const MARK = 'heme-brain ', PERSON = '=== person', HEME = '=== heme', DATA = '\n=== data\n'

/// What the engine is asked for a question of the kernel, or nothing when this is no question for a small model.
/// The first line names the form. With `turns` after it, the second line is what the person said, then come the
/// rules and, after a line `=== person` or `=== heme`, what one of the two said, and after `=== data` what the
/// person has. That last part may hold other people's words, so no line in it is read as such a mark.
/// The examples go as a conversation and the sentence alone at its end: a small model follows that far better
/// than a list, and with anything else in the same message as the sentence it only repeats it. What the person
/// has is a turn of its own just before the sentence: all before it is the same every time, and the engine keeps
/// what it has read of that, which is most of the waiting on a slow device.
/// Without `turns` all of it is asked as it is.
export function asks(question) {
  const nl = question.indexOf('\n'), [name, turns] = question.startsWith(MARK) && nl > 0 ? question.slice(MARK.length, nl).split(' ') : []
  const form = Object.hasOwn(FORMS, name ?? '') ? FORMS[name] : null, text = question.slice(nl + 1)
  if (!form || new TextEncoder().encode(text).length > LONGEST) return null
  const wanted = messages => ({ messages, grammar: form.grammar, max_tokens: form.most, temperature: 0.2, cache_prompt: true })
  if (turns !== 'turns') return wanted([{ role: 'user', content: text }])
  const second = text.indexOf('\n'), data = text.indexOf(DATA)
  if (second < 0 || data < second) return null
  const messages = [], has = text.slice(data + DATA.length)
  let role = 'system', lines = []
  const end = () => messages.push({ role, content: lines.join('\n') })
  for (const l of text.slice(second + 1, data).split('\n')) { if (l === PERSON || l === HEME) { end(); role = l === PERSON ? 'user' : 'assistant'; lines = [] } else lines.push(l) }
  end()
  if (has) messages.push({ role: 'user', content: has }, { role: 'assistant', content: 'SAY I have read it.' })
  messages.push({ role: 'user', content: text.slice(0, second) })
  return wanted(messages)
}

// Where the files stay: the browser's own folder for this site, which no other site and no file manager sees.
const shelf = async make => (await navigator.storage.getDirectory()).getDirectoryHandle('heme-brain', { create: make })
const sizeOf = async (dir, name) => { try { return (await (await dir.getFileHandle(name)).getFile()).size } catch { return 0 } }
const hex = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), x => x.toString(16).padStart(2, '0')).join('')

const NO_NET = 'No connection. Heme will try again later.', WRONG = 'What came was not what Heme asked for, so it was thrown away.'
const NO_ROOM = 'There is not enough room on this device.', NO_START = 'The AI could not start on this device.'

/// Fetches what is missing of one file, piece by piece, each checked before it is kept. A file that is there is whole
/// pieces from its beginning, so after a break it goes on where it stopped.
async function fetchFile(dir, f, signal, got) {
  const handle = await dir.getFileHandle(f.name, { create: true }), file = await handle.createSyncAccessHandle()
  try {
    let have = Math.min(file.getSize(), f.size)
    if (have < f.size) have -= have % PIECE
    file.truncate(have); got(have)
    while (have < f.size) {
      const last = Math.min(f.size, have + PIECE) - 1
      const r = await fetch(f.url, { headers: { Range: `bytes=${have}-${last}` }, redirect: 'follow', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal }).catch(() => null)
      if (!r || !r.ok) throw new Error(NO_NET)
      let b = new Uint8Array(await r.arrayBuffer().catch(() => { throw new Error(NO_NET) }))
      // A server that knows no ranges sends all of it: a small file is taken so, a large one isn't.
      if (r.status === 200 && b.length === f.size && f.size <= PIECE) have = 0
      if (b.length !== last - have + 1 || await hex(b) !== f.pieces[have / PIECE]) throw new Error(WRONG)
      try { file.write(b, { at: have }); file.flush() } catch { throw new Error(NO_ROOM) }
      have += b.length; b = null; got(have)
    }
  } finally { file.close() }
}

/// The jobs, one at a time in the order they came: `handle({id, kind, text})` answers through
/// `answer({id, ok, text})`.
/// `rest` is how long the model stays in memory after the last question, in milliseconds.
export function helper(answer, rest = 180_000) {
  let fetching = null, stop = null, failed = '', bytes = new Map(), engine = null, loading = null, resting = 0, chain = Promise.resolve()
  const all = [...FILES.engine, ...FILES.model], sum = all.reduce((n, f) => n + f.size, 0)
  const whole = async () => { const dir = await shelf(false).catch(() => null); if (!dir) return false; for (const f of all) if (await sizeOf(dir, f.name) !== f.size) return false; return true }
  const part = () => Math.min(99, Math.floor(100 * all.reduce((n, f) => n + (bytes.get(f.name) ?? 0), 0) / sum))
  const get = () => fetching ??= (async () => {
    stop = new AbortController(); failed = ''
    const dir = await shelf(true)
    // Asked for once, the browser doesn't clear this folder by itself when room runs short.
    navigator.storage.persist?.().catch(() => {})
    for (const f of all) await fetchFile(dir, f, stop.signal, n => bytes.set(f.name, n))
  })().catch(e => { failed = String(e.message || e) }).finally(() => { fetching = null })
  /// The engine with the model in it. One loads at a time, and never a second one beside it.
  const load = () => loading ??= (async () => {
    const dir = await shelf(false), kept = async (f, type) => new Blob([await (await dir.getFileHandle(f.name)).getFile()], { type })
    const [js, wasm] = FILES.engine, code = URL.createObjectURL(await kept(js, 'text/javascript'))
    // The engine asks for its wasm by an address. It is handed the checked bytes that are kept here, so nothing
    // goes over the network, and the page's rules about what it may reach need no hole for it.
    const bin = await kept(wasm, 'application/wasm'), net = self.fetch
    self.fetch = (what, how) => String(what?.url ?? what) === WASM ? Promise.resolve(new Response(bin, { headers: { 'content-type': 'application/wasm' } })) : net.call(self, what, how)
    try {
      const quiet = () => {}, { Wllama } = await import(code)
      const w = new Wllama({ default: WASM }, { suppressNativeLog: true, logger: { debug: quiet, log: quiet, warn: quiet, error: quiet } })
      // Its other build, for browsers that lack what this one needs, would come from a server unasked and unchecked.
      w.setCompat(null)
      const model = [await (await dir.getFileHandle(FILES.model[0].name)).getFile()]
      // One conversation at a time, so what was read of the last question is found again for the next.
      const wants = { n_ctx: 8192, n_batch: 512, n_parallel: 1, reasoning: false }
      // On the graphics card when there is one; if that fails, once more on the processor.
      try { await w.loadModel(model, wants) } catch { await w.exit().catch(() => {}); await w.loadModel(model, { ...wants, n_gpu_layers: 0 }) }
      return engine = w
    } finally { self.fetch = net; URL.revokeObjectURL(code) }
  })().catch(e => { loading = null; engine = null; throw e })
  /// The memory goes back when nobody asked for a while: the next question loads it again.
  const unload = async () => { clearTimeout(resting); const w = engine; engine = null; loading = null; if (w) await w.exit().catch(() => {}) }
  const ask = async question => {
    const wanted = asks(question)
    if (!wanted) return TOO_MUCH
    if (!await whole()) return 'FAIL The AI is not here yet.'
    clearTimeout(resting)
    const w = await load().catch(() => null)
    if (!w) return 'FAIL ' + NO_START
    try {
      const limit = AbortSignal.timeout?.(120_000), r = await w.createChatCompletion({ ...wanted, abortSignal: limit })
      return String(r.choices?.[0]?.message?.content ?? '').trim() || 'FAIL The AI said nothing.'
    } catch { await unload(); return 'FAIL The AI gave up on this one.' }
    finally { if (rest >= 0) resting = setTimeout(unload, rest) }
  }
  const state = async begin => {
    if (await whole()) return { ok: true, text: 'ready' }
    if (failed && !begin) { const why = failed; failed = ''; return { ok: false, text: why } }
    if (!fetching && begin) get()
    return fetching ? { ok: true, text: 'part ' + part() } : { ok: false, text: NO_NET }
  }
  return ({ id, kind, text }) => {
    // How far the fetching is can be asked while it runs; everything else waits its turn.
    if (kind === 'how') return state(false).then(s => answer({ id, ...s }), () => answer({ id, ok: false, text: NO_START }))
    chain = chain.then(async () => {
      try {
        if (kind === 'get') return answer({ id, ...await state(true) })
        if (kind === 'drop') {
          stop?.abort(); await fetching; await unload(); bytes = new Map(); failed = ''
          await (await navigator.storage.getDirectory()).removeEntry('heme-brain', { recursive: true }).catch(() => {})
          return answer({ id, ok: true, text: 'gone' })
        }
        if (kind === 'ask') return answer({ id, ok: true, text: await ask(text) })
        answer({ id, ok: false, text: 'The helper does not know this job.' })
      } catch (e) { answer({ id, ok: kind === 'ask', text: kind === 'ask' ? 'FAIL ' + NO_START : String(e.message || e).slice(0, 200) }) }
    })
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  const handle = helper(m => postMessage(m))
  self.onmessage = ev => handle(ev.data)
}
