/* js/bag.js

   AI-GENERATED CODE: PLEASE DO NOT CHANGE THIS FILE

   This file was generated with AI (Claude, by Anthropic) for CSCI 1170
   Assignment 2. It keeps track of a "bag" (like a shopping cart) and shows
   what is in it on your page.

   Think of this file as code written by another developer on your team. You
   can read it and you can use it, but it isn't yours to change. Your job is
   to connect your own code to it, and everything you need for that is
   described below.


   HOW TO SET UP YOUR PAGE

   1. Add an empty element with id="bag-contents" to shop.html, wherever you
      want the bag to appear, for example:

          <div id="bag-contents"></div>

      This file fills that element in for you, and it updates it every time
      the bag changes.

   2. Load the files in this order, in the <head> of shop.html:

          <script src="data/your-category.js" defer></script>
          <script src="js/bag.js" defer></script>
          <script src="js/script.js" defer></script>


   FUNCTIONS YOU CAN CALL FROM js/script.js

   addToBag(item, quantity)
       Adds an item to the bag.
       item       One object from your items array. It must have an id and a
                  name. The price is optional, and an item with no price (or a
                  price of 0) shows as "Free".
       quantity   A whole number, 1 or more. If you leave it out, 1 is used.
                  A number typed into an input box is fine, even though it
                  arrives as text.
       If the item is already in the bag, the quantity is added on to what is
       already there.
       Returns true if the item was added. Returns false if it wasn't, and
       prints a message in the Console (in DevTools) saying why.

       Example:   addToBag(items[0], 2);

   getBag()
       Returns a copy of what is in the bag, as an array of objects like this:

           { id: "c01", name: "Oat milk latte", price: 5.25, quantity: 2 }

       Changing this copy does not change the bag.

       Example:   let inMyBag = getBag();
                  console.log(inMyBag.length + " different items in the bag");

   onBagChange(callback)
       Gives the bag a function to call every time the bag changes, that is,
       when something is added or removed. Your function receives the same
       array that getBag() returns.

       Example:   onBagChange(function (bagItems) {
                      console.log("The bag changed", bagItems);
                  });

   loadBag(savedItems)
       Replaces what is in the bag with savedItems, an array shaped like the
       one getBag() returns. You don't need this for the requirements. It is
       here in case you would like to make the bag remember its contents for
       the Creative Curiosity Corner.


   STYLING THE BAG

   This file adds no styles of its own. These are the classes it uses, so
   you can style them in css/styles.css:

       .bag-list      the list of items in the bag (a <ul>)
       .bag-item      one item in the bag (an <li>)
       .bag-remove    the "Remove" button next to each item
       .bag-total     the line that shows the total
       .bag-empty     the message shown when the bag is empty
*/


/* ------------------------------------------------------------------------
   Everything below this line is how the bag works. You are welcome to read
   it, but please don't change it.
   ------------------------------------------------------------------------ */

let bagItems = [];
let bagListeners = [];

function addToBag(item, quantity) {
    if (quantity === undefined) {
        quantity = 1;
    }

    if (item === undefined || item === null || item.id === undefined || item.name === undefined) {
        console.warn("addToBag: the item needs an id and a name. Check the object you passed in:", item);
        return false;
    }

    quantity = Number(quantity);

    if (Number.isInteger(quantity) === false || quantity < 1) {
        console.warn("addToBag: the quantity needs to be a whole number, 1 or more. It was:", quantity);
        return false;
    }

    let itemInBag = findInBag(item.id);

    if (itemInBag !== null) {
        itemInBag.quantity = itemInBag.quantity + quantity;
    } else {
        bagItems.push({
            id: String(item.id),
            name: String(item.name),
            price: Number(item.price) || 0,
            quantity: quantity
        });
    }

    bagChanged();
    return true;
}

function getBag() {
    let copy = [];
    for (let bagItem of bagItems) {
        copy.push({
            id: bagItem.id,
            name: bagItem.name,
            price: bagItem.price,
            quantity: bagItem.quantity
        });
    }
    return copy;
}

function onBagChange(callback) {
    if (typeof callback !== "function") {
        console.warn("onBagChange: please pass in a function. It was:", callback);
        return;
    }
    bagListeners.push(callback);
}

function loadBag(savedItems) {
    if (Array.isArray(savedItems) === false) {
        console.warn("loadBag: please pass in an array. It was:", savedItems);
        return false;
    }

    let newItems = [];
    for (let saved of savedItems) {
        let quantity = Number(saved.quantity);
        if (saved.id === undefined || saved.name === undefined || Number.isInteger(quantity) === false || quantity < 1) {
            console.warn("loadBag: skipped an item that was missing an id, a name or a whole-number quantity:", saved);
            continue;
        }
        newItems.push({
            id: String(saved.id),
            name: String(saved.name),
            price: Number(saved.price) || 0,
            quantity: quantity
        });
    }

    bagItems = newItems;
    bagChanged();
    return true;
}

function removeFromBag(id) {
    let kept = [];
    for (let bagItem of bagItems) {
        if (bagItem.id !== String(id)) {
            kept.push(bagItem);
        }
    }
    bagItems = kept;
    bagChanged();
}

function findInBag(id) {
    for (let bagItem of bagItems) {
        if (bagItem.id === String(id)) {
            return bagItem;
        }
    }
    return null;
}

function bagChanged() {
    showBag();
    for (let listener of bagListeners) {
        listener(getBag());
    }
}

function formatPrice(amount) {
    if (amount === 0) {
        return "Free";
    }
    return new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(amount);
}

function showBag() {
    let box = document.getElementById("bag-contents");

    if (box === null) {
        console.warn('bag.js: there is no element with id="bag-contents" on this page, so the bag has nowhere to show.');
        return;
    }

    box.textContent = "";

    if (bagItems.length === 0) {
        let message = document.createElement("p");
        message.className = "bag-empty";
        message.textContent = "Your bag is empty.";
        box.appendChild(message);
        return;
    }

    let list = document.createElement("ul");
    list.className = "bag-list";
    let total = 0;

    for (let bagItem of bagItems) {
        let lineTotal = bagItem.price * bagItem.quantity;
        total = total + lineTotal;

        let row = document.createElement("li");
        row.className = "bag-item";

        let text = document.createElement("span");
        text.textContent = bagItem.name + " × " + bagItem.quantity + ": " + formatPrice(lineTotal);

        let button = document.createElement("button");
        button.type = "button";
        button.className = "bag-remove";
        button.dataset.id = bagItem.id;
        button.textContent = "Remove";
        button.setAttribute("aria-label", "Remove " + bagItem.name + " from your bag");

        row.appendChild(text);
        row.appendChild(button);
        list.appendChild(row);
    }

    let totalLine = document.createElement("p");
    totalLine.className = "bag-total";
    totalLine.textContent = "Total: " + formatPrice(total);

    box.appendChild(list);
    box.appendChild(totalLine);
}

function setUpBag() {
    let box = document.getElementById("bag-contents");

    if (box !== null) {
        box.addEventListener("click", function (event) {
            let button = event.target.closest(".bag-remove");
            if (button !== null) {
                removeFromBag(button.dataset.id);
            }
        });
    }

    showBag();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setUpBag);
} else {
    setUpBag();
}
