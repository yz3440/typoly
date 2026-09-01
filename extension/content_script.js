let typoIndex = Math.random(1);
// let ranger = document.getElementById("myTypoIndex");

// ranger.onchange = () => {
//     typoIndex = ranger.value;
//     walkAndObserve(document);
// };

function walk(rootNode) {
    // Find all the text nodes in rootNode
    var walker = document.createTreeWalker(
            rootNode,
            NodeFilter.SHOW_TEXT,
            null,
            false
        ),
        node;

    // Modify each text node's value
    while (node = walker.nextNode()) {
        handleText(node);
    }
}

function handleText(textNode) {
    let paragraph = textNode.nodeValue;
    let words = paragraph.split(" ");
    // console.log(words);
    let output = "";

    words.forEach(word => {
        let beforeWord = "";
        let afterWord = "";
        let trimmedWord = word;
        var isCapitalized = false;

        if (word[0] && !isLetter(word[0])) {
            beforeWord = word[0];
            trimmedWord = trimmedWord.substring(1);
        }
        if (word[word.length - 1] && !isLetter(word[word.length - 1])) {
            afterWord = word[word.length - 1];
            trimmedWord = trimmedWord.substring(0, word.length - 1);
        }


        if (trimmedWord.length > 0) {
            if (trimmedWord[0] !== trimmedWord[0].toLowerCase()) {
                isCapitalized = true;
                // console.log(trimmedWord);
            }
            trimmedWord = trimmedWord.toLowerCase();
        }


        if (trimmedWord.length > 0 && typo.hasOwnProperty(trimmedWord) && Math.random() < typoIndex) {
            let candidateTypo = typo[trimmedWord];
            let temp = candidateTypo[Math.floor(Math.random() * candidateTypo.length)];
            if (isCapitalized) temp = temp[0].toUpperCase() + temp.substring(1);
            // console.log(trimmedWord + "++++" + temp);
            output += beforeWord + temp + afterWord + " ";

        } else {
            output += word + ' ';
        }
        textNode.nodeValue = output;

    });

}


// Returns true if a node should *not* be altered in any way
function isForbiddenNode(node) {
    return node.isContentEditable || // DraftJS and many others
        (node.parentNode && node.parentNode.isContentEditable) || // Special case for Gmail
        (node.tagName && (node.tagName.toLowerCase() == "textarea" || // Some catch-alls
            node.tagName.toLowerCase() == "input"));
}

// The callback used for the document body and title observers
function observerCallback(mutations) {
    var i, node;

    mutations.forEach(function (mutation) {
        for (i = 0; i < mutation.addedNodes.length; i++) {
            node = mutation.addedNodes[i];
            if (isForbiddenNode(node)) {
                // Should never operate on user-editable content
                continue;
            } else if (node.nodeType === 3) {
                // Replace the text for text nodes
                handleText(node);
            } else {
                // Otherwise, find text nodes within the given node and replace text
                walk(node);
            }
        }
    });
}

// Walk the doc (document) body, replace the title, and observe the body and title
function walkAndObserve(doc) {

    var docTitle = doc.getElementsByTagName('title')[0],
        observerConfig = {
            characterData: true,
            childList: true,
            subtree: true
        },
        bodyObserver, titleObserver;

    // Do the initial text replacements in the document body and title
    walk(doc.body);
    // doc.title = replaceText(doc.title);

    // Observe the body so that we replace text in any added/modified nodes
    bodyObserver = new MutationObserver(observerCallback);
    bodyObserver.observe(doc.body, observerConfig);

    // Observe the title so we can handle any modifications there
    if (docTitle) {
        titleObserver = new MutationObserver(observerCallback);
        titleObserver.observe(docTitle, observerConfig);
    }
}

function isLetter(str) {
    return str.length === 1 && str.match(/[a-z]/i);
}


walkAndObserve(document);